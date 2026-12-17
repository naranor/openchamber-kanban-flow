import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { createEmptyBoard, openParentsOf, type BoardState } from '../src/domain/index.ts';
import { createServiceApp } from '../src/service/app.ts';
import { wakeModeAfterApply } from '../src/service/dispatcher.ts';
import { createUnavailablePrCompletionChecksPort } from '../src/service/prCompletionChecks.ts';
import { expandApplySwarmTemplate } from '../src/service/swarmWire.ts';
const auth = { authorization: 'Bearer secret' };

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
  let idCounter = 0;
  const memory = memoryFiles();
  const emits: Array<{ topic: string }> = [];
  const app = createServiceApp({
    dataDir: 'unused',
    token: 'secret',
    port: 0,
    nowIso: () => 'NOW',
    newId: () => {
      idCounter += 1;
      return `id-${String(idCounter)}`;
    },
    prCompletionChecks: createUnavailablePrCompletionChecksPort(),
    emit: async (topic) => {
      emits.push({ topic });
    },
    readFile: memory.readFile,
    writeFile: memory.writeFile,
    renameFile: memory.renameFile,
  });
  return { app, memory, emits };
}

function validWire() {
  return {
    rootTitle: 'Root',
    rootDescription: 'Shared plan',
    workers: [
      { title: 'W1', assigneeProjectId: 'proj-w1' },
      { title: 'W2', assigneeProjectId: 'proj-w2' },
    ],
    verifier: { title: 'Verifier', assigneeProjectId: 'proj-v' },
    assembler: { title: 'Assembler', assigneeProjectId: 'proj-a' },
  };
}

async function migrate(app: ReturnType<typeof createServiceApp>) {
  await app.handle({ method: 'POST', path: '/v1/migrate', headers: auth, body: {} });
}

describe('swarm template service', () => {
  test('expand order and no linkCardParent', () => {
    let n = 0;
    const commands = expandApplySwarmTemplate(validWire(), 'NOW', () => {
      n += 1;
      return `id-${String(n)}`;
    });
    expect(commands.map((command) => command.type)).toEqual([
      'createCard',
      'updateCard',
      'createCard',
      'setCardAssignee',
      'createCard',
      'setCardAssignee',
      'createCard',
      'setCardAssignee',
      'createCard',
      'setCardAssignee',
      'recordSwarmTemplateApplied',
    ]);
    expect(commands.some((command) => command.type === 'linkCardParent')).toBe(false);
    const update = commands[1];
    expect(update?.type === 'updateCard' && update.input.priorityText).toBe('');
    expect(update?.type === 'updateCard' && update.input.description).toBe('Shared plan');
  });

  test('APPLY_TYPES is 36 and composite if not wireCommand', () => {
    const appSrc = readFileSync('src/service/app.ts', 'utf8');
    const match = appSrc.match(/const APPLY_TYPES = \[([\s\S]*?)\] as const;/);
    const types = [...(match?.[1] ?? '').matchAll(/'([^']+)'/g)].map((entry) => entry[1]);
    expect(types).toHaveLength(45);
    expect(types).toContain('applySwarmTemplate');
    expect(appSrc).toMatch(/type === 'applySwarmTemplate'/);
    const wireBlock = appSrc.slice(appSrc.indexOf('function wireCommand'), appSrc.length);
    expect(wireBlock).not.toMatch(/case 'applySwarmTemplate'/);
  });

  test('successful apply creates topology and emits once', async () => {
    const { app, memory, emits } = appOf();
    await migrate(app);
    emits.length = 0;
    const before = memory.files.get([...memory.files.keys()][0] as string);
    const response = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: { boardSlug: 'default', command: { type: 'applySwarmTemplate', input: validWire() } },
    });
    expect(response.status).toBe(200);
    expect(emits).toEqual([{ topic: 'kanban-flow.board-changed' }]);
    const body = response.body as {
      board: BoardState;
      events: Array<{ kind: string }>;
    };
    const board = body.board;
    const root = board.tasks.find((task) => task.title === 'Root');
    const worker1 = board.tasks.find((task) => task.title === 'W1');
    const worker2 = board.tasks.find((task) => task.title === 'W2');
    const verifier = board.tasks.find((task) => task.title === 'Verifier');
    const assembler = board.tasks.find((task) => task.title === 'Assembler');
    if (
      root === undefined ||
      worker1 === undefined ||
      worker2 === undefined ||
      verifier === undefined ||
      assembler === undefined
    ) {
      throw new Error('swarm cards missing');
    }
    expect(root.columnId).toBe('done');
    expect(root.description).toBe('Shared plan');
    expect(worker1.columnId).toBe('ready');
    expect(worker2.columnId).toBe('ready');
    expect(worker1.parentIds).toEqual([root.id]);
    expect(worker2.parentIds).toEqual([root.id]);
    expect(worker1.goal).toBeUndefined();
    expect(worker1.skills).toBeUndefined();
    expect(verifier.columnId).toBe('todo');
    expect(verifier.parentIds).toEqual([worker1.id, worker2.id]);
    expect(verifier.assigneeProjectId).toBe('proj-v');
    expect(openParentsOf(board, verifier.id).length).toBeGreaterThan(0);
    expect(assembler.columnId).toBe('todo');
    expect(assembler.parentIds).toEqual([verifier.id]);
    expect(body.events.some((event) => event.kind === 'card.swarm_template_applied')).toBe(true);
    expect(before).not.toEqual([...memory.files.values()][0]);
  });

  test('blank assignee rejects with 400 and unchanged document', async () => {
    const { app, memory, emits } = appOf();
    await migrate(app);
    const snapshot = [...memory.files.entries()];
    emits.length = 0;
    const response = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'applySwarmTemplate',
          input: {
            ...validWire(),
            verifier: { title: 'Verifier', assigneeProjectId: '  ' },
          },
        },
      },
    });
    expect(response.status).toBe(400);
    expect((response.body as { error?: string }).error).toBe('Project id is required');
    expect([...memory.files.entries()]).toEqual(snapshot);
    expect(emits).toEqual([]);
  });

  test('empty workers and blank title and invalid wire', async () => {
    const { app, memory } = appOf();
    await migrate(app);
    const snapshot = [...memory.files.entries()];
    const emptyWorkers = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'applySwarmTemplate', input: { ...validWire(), workers: [] } },
      },
    });
    expect(emptyWorkers.status).toBe(400);
    expect((emptyWorkers.body as { error?: string }).error).toBe('Swarm workers are required');
    const blankTitle = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'applySwarmTemplate', input: { ...validWire(), rootTitle: '  ' } },
      },
    });
    expect(blankTitle.status).toBe(400);
    expect((blankTitle.body as { error?: string }).error).toBe('Card title is required');
    const badShape = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'applySwarmTemplate',
          input: { ...validWire(), workers: 'nope' },
        },
      },
    });
    expect(badShape.status).toBe(400);
    expect((badShape.body as { error?: string }).error).toBe('Invalid apply wire');
    expect([...memory.files.entries()]).toEqual(snapshot);
  });

  test('wakeModeAfterApply for swarm', () => {
    const before = createEmptyBoard();
    const afterReady = {
      ...before,
      tasks: [
        {
          id: 'w',
          title: 'w',
          description: '',
          columnId: 'ready' as const,
          createdAtIso: 'NOW',
          updatedAtIso: 'NOW',
        },
      ],
    };
    expect(wakeModeAfterApply('applySwarmTemplate', before, afterReady)).toBe('claim');
    expect(wakeModeAfterApply('applySwarmTemplate', before, before)).toBeUndefined();
  });
});
