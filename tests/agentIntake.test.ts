import { describe, expect, test } from 'bun:test';
import {
  buildSessionStartPrompt,
  createCard,
  createCardGraph,
  createEmptyBoard,
  editCardFields,
  linkCardParent,
  ORCHESTRATOR_PROTOCOL,
} from '../src/domain/index.ts';
import { projectCatalogBody } from '../src/host/projectCatalogBody.ts';
import { ORCHESTRATOR_PROTOCOL as PLUGIN_PROTOCOL } from '../src/plugin/intakeTools.ts';
import { createServiceApp } from '../src/service/app.ts';
import { createUnavailablePrCompletionChecksPort } from '../src/service/prCompletionChecks.ts';
import { serializeBoardState } from '../src/store/index.ts';
import { loadPluginTools, requireTool } from './pluginTools.ts';

const NOW = '2026-12-16T00:00:00.000Z';

function memoryFiles() {
  const files = new Map<string, string>();
  return {
    files,
    readFile: async (path: string) => files.get(path),
    writeFile: async (path: string, content: string) => {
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

function appOf(newId: () => string = () => 'id-1') {
  const memory = memoryFiles();
  const emits: string[] = [];
  const app = createServiceApp({
    dataDir: 'unused',
    token: 'secret',
    port: 0,
    nowIso: () => NOW,
    newId,
    prCompletionChecks: createUnavailablePrCompletionChecksPort(),
    emit: async (topic) => {
      emits.push(topic);
    },
    readFile: memory.readFile,
    writeFile: memory.writeFile,
    renameFile: memory.renameFile,
  });
  return { app, memory, emits };
}

const auth = { authorization: 'Bearer secret' };

async function migrate(app: ReturnType<typeof appOf>['app']): Promise<void> {
  const response = await app.handle({
    method: 'POST',
    path: '/v1/migrate',
    headers: auth,
    body: {},
  });
  expect(response.status).toBe(200);
}

describe('agent intake graph', () => {
  test('orchestrator text stays off the worker prompt and matches the plugin copy', () => {
    expect(PLUGIN_PROTOCOL).toBe(ORCHESTRATOR_PROTOCOL);
    const board = createCard(createEmptyBoard(), {
      id: 'card-1',
      title: 'Card',
      columnId: 'todo',
      nowIso: NOW,
    });
    const card = board.tasks[0];
    if (card === undefined) {
      throw new Error('missing card');
    }
    const prompt = buildSessionStartPrompt(board, card, 'default');
    expect(prompt.startsWith('Orchestrator protocol:')).toBe(false);
    expect(prompt).toContain('Before other board actions, call kanban_show for this card.');
    expect(prompt).toContain(
      'Follow-up work is a new card via kanban_create or kanban_create_graph.',
    );
    expect(prompt).toContain('kanban_acquire_lock');
    expect(prompt).not.toContain('Orchestrator protocol:');
  });

  test('agent create keeps ready and rejects running, done, review, and ready without a project', () => {
    const board = createEmptyBoard();
    expect(() =>
      createCard(board, {
        id: 'a',
        title: 'Run',
        columnId: 'running',
        nowIso: NOW,
        agentPlacement: true,
      }),
    ).toThrow('Cannot create a card in running');
    expect(() =>
      createCard(board, {
        id: 'a',
        title: 'Done',
        columnId: 'done',
        nowIso: NOW,
        agentPlacement: true,
      }),
    ).toThrow('Use kanban_complete to move a card to done');
    expect(() =>
      createCard(board, {
        id: 'a',
        title: 'Review',
        columnId: 'review',
        nowIso: NOW,
        agentPlacement: true,
      }),
    ).toThrow('Use kanban_request_review to move a card to review');
    expect(() =>
      createCard(board, {
        id: 'a',
        title: 'Ready',
        columnId: 'ready',
        nowIso: NOW,
        agentPlacement: true,
      }),
    ).toThrow('Project is required to create a ready card');
    const ready = createCard(board, {
      id: 'a',
      title: 'Ready',
      columnId: 'ready',
      nowIso: NOW,
      agentPlacement: true,
      assigneeProjectId: 'p1',
      description: 'Decide',
      priority: 2,
    });
    expect(ready.tasks[0]).toMatchObject({
      columnId: 'ready',
      description: 'Decide',
      priority: 2,
      assigneeProjectId: 'p1',
    });
    const parent = createCard(board, {
      id: 'parent',
      title: 'Parent',
      columnId: 'todo',
      nowIso: NOW,
    });
    const withChild = createCard(parent, {
      id: 'child',
      title: 'Child',
      columnId: 'ready',
      nowIso: NOW,
      parentIds: ['parent'],
    });
    expect(withChild.tasks.find((task) => task.id === 'child')?.columnId).toBe('ready');
  });

  test('graph creates a ready root and todo children, then replays the same ids', () => {
    const board = createEmptyBoard();
    const nodes = [
      {
        tempId: 'root',
        title: 'Root',
        columnId: 'ready' as const,
        description: 'Ship it',
        priority: 1,
        assigneeProjectId: 'p1',
      },
      {
        tempId: 'left',
        title: 'Left',
        columnId: 'todo' as const,
        parentTempIds: ['root'],
      },
      {
        tempId: 'right',
        title: 'Right',
        columnId: 'todo' as const,
        parentTempIds: ['root'],
      },
    ];
    const ids = [
      { tempId: 'root', cardId: 'c-root' },
      { tempId: 'left', cardId: 'c-left' },
      { tempId: 'right', cardId: 'c-right' },
    ];
    const created = createCardGraph(board, {
      nodes,
      ids,
      nowIso: NOW,
      idempotencyKey: ' graph-k ',
    });
    expect(created.tasks.map((task) => task.id)).toEqual(['c-right', 'c-left', 'c-root']);
    expect(created.tasks.find((task) => task.id === 'c-root')).toMatchObject({
      columnId: 'ready',
      description: 'Ship it',
      priority: 1,
      assigneeProjectId: 'p1',
    });
    expect(created.tasks.find((task) => task.id === 'c-left')?.parentIds).toEqual(['c-root']);
    expect(created.graphIdempotencyKeys?.['graph-k']).toEqual(ids);
    expect(created.idempotencyKeys).toBeUndefined();
    const readyUnderOpen = createCardGraph(board, {
      nodes: [
        {
          tempId: 'root',
          title: 'Root',
          columnId: 'todo',
          description: '',
        },
        {
          tempId: 'child',
          title: 'Child',
          columnId: 'ready',
          parentTempIds: ['root'],
          assigneeProjectId: 'p1',
        },
      ],
      ids: [
        { tempId: 'root', cardId: 'r' },
        { tempId: 'child', cardId: 'c' },
      ],
      nowIso: NOW,
    });
    expect(readyUnderOpen.tasks.find((task) => task.id === 'c')?.columnId).toBe('ready');
  });

  test('edit patches one field and link keeps a ready child ready', () => {
    let board = createCard(createEmptyBoard(), {
      id: 'a',
      title: 'A',
      columnId: 'ready',
      nowIso: NOW,
      description: 'Old',
      priority: 1,
      assigneeProjectId: 'p1',
    });
    board = editCardFields(board, { id: 'a', description: 'New', nowIso: NOW });
    expect(board.tasks[0]).toMatchObject({
      title: 'A',
      description: 'New',
      priority: 1,
      assigneeProjectId: 'p1',
    });
    board = createCard(board, { id: 'b', title: 'B', columnId: 'todo', nowIso: NOW });
    const child = createCard(board, {
      id: 'c',
      title: 'C',
      columnId: 'ready',
      nowIso: NOW,
      assigneeProjectId: 'p1',
    });
    const linked = linkCardParent(child, { childId: 'c', parentId: 'b', nowIso: NOW });
    expect(linked.tasks.find((task) => task.id === 'c')?.columnId).toBe('ready');
  });

  test('service graph replays without a second write and catalog stays out of the document', async () => {
    let next = 0;
    const { app, memory, emits } = appOf(() => {
      next += 1;
      return `id-${String(next)}`;
    });
    await migrate(app);
    emits.length = 0;
    const nodes = [
      {
        tempId: 'root',
        title: 'Root',
        columnId: 'ready',
        description: 'Ship it',
        priority: '1',
        assigneeProjectId: 'p1',
      },
      { tempId: 'left', title: 'Left', columnId: 'todo', parentTempIds: ['root'] },
      { tempId: 'right', title: 'Right', columnId: 'todo', parentTempIds: ['root'] },
    ];
    const first = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'createCardGraph', input: { nodes, idempotencyKey: 'graph-k' } },
      },
    });
    expect(first.status).toBe(200);
    const firstBody = first.body as { graphCards: { tempId: string; cardId: string }[] };
    expect(firstBody.graphCards).toEqual([
      { tempId: 'root', cardId: 'id-1' },
      { tempId: 'left', cardId: 'id-2' },
      { tempId: 'right', cardId: 'id-3' },
    ]);
    expect(emits).toEqual(['kanban-flow.board-changed']);
    const writes = memory.files.size;
    const second = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'createCardGraph',
          input: {
            nodes: [{ tempId: 'other', title: 'Other', columnId: 'todo' }],
            idempotencyKey: 'graph-k',
          },
        },
      },
    });
    expect(second.status).toBe(200);
    expect((second.body as { graphCards: unknown }).graphCards).toEqual(firstBody.graphCards);
    expect(emits).toEqual(['kanban-flow.board-changed']);
    expect(memory.files.size).toBe(writes);
    expect(next).toBe(3);

    const unpublished = await app.handle({ method: 'GET', path: '/v1/projects', headers: auth });
    expect(unpublished.status).toBe(503);
    expect((unpublished.body as { error: string }).error).toBe('Project catalog is unavailable');
    const published = await app.handle({
      method: 'POST',
      path: '/v1/project-catalog',
      headers: auth,
      body: { projects: [{ id: 'p1', name: 'App', directory: 'C:/app' }] },
    });
    expect(published.status).toBe(200);
    expect(emits).toEqual(['kanban-flow.board-changed']);
    const projects = await app.handle({ method: 'GET', path: '/v1/projects', headers: auth });
    expect(projects.status).toBe(200);
    expect(projects.body).toEqual({ projects: [{ id: 'p1', name: 'App', directory: 'C:/app' }] });
    const stored = [...memory.files.values()].join('\n');
    expect(stored.includes('project-catalog')).toBe(false);
    expect(stored.includes('"projects"')).toBe(false);

    const listed = await app.handle({
      method: 'GET',
      path: '/v1/boards/default/cards',
      headers: auth,
    });
    expect(listed.status).toBe(200);
    const cards = (
      listed.body as { cards: { id: string; priority?: number; assigneeProjectId?: string }[] }
    ).cards;
    expect(cards.map((card) => card.id)).toEqual(['id-3', 'id-2', 'id-1']);
    expect(cards.find((card) => card.id === 'id-1')).toMatchObject({
      priority: 1,
      assigneeProjectId: 'p1',
    });

    const shown = await app.handle({
      method: 'GET',
      path: '/v1/cards/id-1?boardSlug=default',
      headers: auth,
    });
    expect(shown.status).toBe(200);
    expect(shown.body).toMatchObject({ priority: 1, assigneeProjectId: 'p1' });
  });

  test('project catalog body skips loading and publishes ready or error', () => {
    expect(projectCatalogBody({ status: 'loading', projects: [] })).toBeUndefined();
    expect(
      projectCatalogBody({
        status: 'ready',
        projects: [{ id: 'p1', name: 'App', directory: 'C:/app' }],
      }),
    ).toEqual({ projects: [{ id: 'p1', name: 'App', directory: 'C:/app' }] });
    expect(
      projectCatalogBody({ status: 'error', projects: [], message: 'Failed to load projects' }),
    ).toEqual({ unavailable: true, message: 'Failed to load projects' });
  });

  test('kanban_list description starts with the protocol and omits a required board slug', async () => {
    const tools = await loadPluginTools();
    const list = requireTool(tools, 'kanban_list');
    expect(list.description?.startsWith(ORCHESTRATOR_PROTOCOL)).toBe(true);
    expect(list.input.required ?? []).not.toContain('boardSlug');
    const projects = requireTool(tools, 'kanban_projects');
    expect(projects.input.required ?? []).not.toContain('boardSlug');
    const serialized = serializeBoardState(createEmptyBoard());
    expect(serialized).not.toHaveProperty('graphIdempotencyKeys');
  });
});
