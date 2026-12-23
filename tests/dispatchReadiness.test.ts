import { describe, expect, test } from 'bun:test';
import {
  applyBoardCommand,
  type BoardState,
  createCard,
  createCardGraph,
  createEmptyBoard,
  explainDispatchIdle,
  ORCHESTRATOR_PROTOCOL,
  setBoardDispatcherSettings,
} from '../src/domain/index.ts';
import { ORCHESTRATOR_PROTOCOL as PLUGIN_PROTOCOL } from '../src/plugin/intakeTools.ts';
import { createServiceApp } from '../src/service/app.ts';
import { prepareNextClaim } from '../src/service/dispatcher.ts';
import { createUnavailablePrCompletionChecksPort } from '../src/service/prCompletionChecks.ts';
import { deserializeBoardState, serializeBoardState } from '../src/store/index.ts';
import { boardOf, seedCard } from './support/host.ts';

const NOW = '2026-12-16T12:00:00.000Z';
const auth = { authorization: 'Bearer secret' };

function withDefault(projectId: string | undefined, extra: Partial<BoardState> = {}): BoardState {
  return {
    ...createEmptyBoard(),
    ...extra,
    ...(projectId === undefined ? {} : { defaultProjectId: projectId }),
  };
}

describe('dispatch readiness domain', () => {
  test('agent ready create uses the default and an explicit project wins', () => {
    const board = withDefault('p1');
    const created = createCard(board, {
      id: 'c',
      title: 'Ship',
      columnId: 'ready',
      nowIso: NOW,
      agentPlacement: true,
    });
    expect(created.tasks[0]?.assigneeProjectId).toBe('p1');

    const explicit = createCard(board, {
      id: 'e',
      title: 'Ship',
      columnId: 'ready',
      nowIso: NOW,
      agentPlacement: true,
      assigneeProjectId: 'agent-p',
    });
    expect(explicit.tasks[0]?.assigneeProjectId).toBe('agent-p');
  });

  test('agent ready create without a default is rejected and todo does not inherit', () => {
    expect(() =>
      createCard(createEmptyBoard(), {
        id: 'c',
        title: 'Ship',
        columnId: 'ready',
        nowIso: NOW,
        agentPlacement: true,
      }),
    ).toThrow('Project is required to create a ready card');

    const todo = createCard(withDefault('p1'), {
      id: 't',
      title: 'Later',
      columnId: 'todo',
      nowIso: NOW,
      agentPlacement: true,
    });
    expect(todo.tasks[0]?.assigneeProjectId).toBeUndefined();

    const human = createCard(withDefault('p1'), {
      id: 'h',
      title: 'Human',
      columnId: 'ready',
      nowIso: NOW,
    });
    expect(human.tasks[0]?.assigneeProjectId).toBeUndefined();
  });

  test('graph ready node uses the default project', () => {
    const created = createCardGraph(withDefault('p1'), {
      nodes: [{ tempId: 'root', title: 'Root', columnId: 'ready' }],
      ids: [{ tempId: 'root', cardId: 'c-root' }],
      nowIso: NOW,
    });
    expect(created.tasks[0]?.assigneeProjectId).toBe('p1');
  });

  test('blank default project is rejected and null clears it', () => {
    const board = withDefault('p1');
    expect(() =>
      setBoardDispatcherSettings(board, { defaultProjectId: '   ', nowIso: NOW }),
    ).toThrow('Default project id is required');
    expect(board.defaultProjectId).toBe('p1');
    const cleared = setBoardDispatcherSettings(board, { defaultProjectId: null, nowIso: NOW });
    expect(cleared.defaultProjectId).toBeUndefined();
  });

  test('settings command records the default project', () => {
    const outcome = applyBoardCommand(
      createEmptyBoard(),
      { type: 'setBoardDispatcherSettings', input: { defaultProjectId: 'p1', nowIso: NOW } },
      0,
    );
    expect(outcome.board.defaultProjectId).toBe('p1');
    expect(outcome.events[0]?.kind).toBe('board.dispatcher_settings_set');
  });

  test('idle report names the four reasons and skips a project the default will fill', () => {
    const off = explainDispatchIdle(createEmptyBoard(), NOW);
    expect(off.reasons[0]).toEqual({
      code: 'dispatcher_off',
      message: 'Dispatcher is off: maxConcurrentRunning is unset',
    });

    const missing = explainDispatchIdle(
      {
        ...createEmptyBoard(),
        maxConcurrentRunning: 1,
        tasks: [seedCard('c1', 'ready', 'Needs project')],
      },
      NOW,
    );
    expect(missing.reasons).toEqual([
      { code: 'failure_limit_unset', message: 'limit unset' },
      { code: 'missing_project', message: 'Project is required to start', cardId: 'c1' },
    ]);

    const filled = explainDispatchIdle(
      {
        ...withDefault('p1', { maxConcurrentRunning: 1 }),
        tasks: [seedCard('c1', 'ready', 'Filled')],
      },
      NOW,
    );
    expect(filled.reasons.some((reason) => reason.code === 'missing_project')).toBe(false);

    const blocked = explainDispatchIdle(
      {
        ...createEmptyBoard(),
        maxConcurrentRunning: 1,
        tasks: [
          seedCard('parent', 'todo', 'Parent'),
          {
            ...seedCard('child', 'ready', 'Child', undefined, 'p1', ['parent']),
          },
          {
            ...seedCard('later', 'ready', 'Later', undefined, 'p1'),
            scheduledAtIso: '2099-01-01T00:00:00.000Z',
          },
        ],
      },
      NOW,
    );
    expect(blocked.reasons.map((reason) => reason.code)).toEqual([
      'failure_limit_unset',
      'future_schedule',
    ]);
    expect(blocked.reasons[1]?.message).toBe('Scheduled start is in the future');
  });

  test('protocol names the default project and diagnostics', () => {
    expect(PLUGIN_PROTOCOL).toBe(ORCHESTRATOR_PROTOCOL);
    expect(ORCHESTRATOR_PROTOCOL).toContain('board default project');
    expect(ORCHESTRATOR_PROTOCOL).toContain('kanban_diagnostics');
    expect(ORCHESTRATOR_PROTOCOL).toContain('kanban_resolve_blocked');
    expect(ORCHESTRATOR_PROTOCOL).toContain('kanban_comment');
    expect(ORCHESTRATOR_PROTOCOL).toContain('kanban_request_triage');
    expect(ORCHESTRATOR_PROTOCOL).toContain('blocked card');
    expect(ORCHESTRATOR_PROTOCOL).not.toContain('This version has no board default project');
  });
});

describe('dispatch readiness store', () => {
  test('default project round-trips, omits when unset, and rejects blank', () => {
    const state = {
      ...createEmptyBoard(),
      defaultProjectId: 'p1',
      maxAttachmentBytes: 10,
    };
    const encoded = serializeBoardState(state);
    const keys = Object.keys(encoded as Record<string, unknown>);
    expect(keys.indexOf('defaultProjectId')).toBe(keys.indexOf('nudgeMaxAttempts') + 1);
    expect(keys.indexOf('maxAttachmentBytes')).toBe(keys.indexOf('defaultProjectId') + 1);
    expect(deserializeBoardState(encoded).defaultProjectId).toBe('p1');
    expect(serializeBoardState(createEmptyBoard())).not.toHaveProperty('defaultProjectId');
    expect(() => deserializeBoardState({ tasks: [], defaultProjectId: '   ' })).toThrow(
      'Invalid board payload in storage',
    );
  });
});

describe('dispatch readiness claim', () => {
  test('cap and default project start a ready card that has no project', () => {
    const board = withDefault('p1', {
      maxConcurrentRunning: 1,
      tasks: [seedCard('c', 'ready', 'Go')],
    });
    const prepared = prepareNextClaim({
      board,
      events: [],
      nowIso: NOW,
      skipCardIds: new Set(),
      boardSlug: 'ops',
    });
    expect(prepared.prepared?.projectId).toBe('p1');
    expect(prepared.prepared?.cardId).toBe('c');
    expect(prepared.events.some((event) => event.kind === 'card.assigned')).toBe(true);
    expect(prepared.board.tasks.find((task) => task.id === 'c')?.assigneeProjectId).toBe('p1');
  });

  test('unset cap prepares nothing and a missing default does not assign', () => {
    const unset = prepareNextClaim({
      board: withDefault('p1', { tasks: [seedCard('c', 'ready', 'Go')] }),
      events: [],
      nowIso: NOW,
      skipCardIds: new Set(),
      boardSlug: 'ops',
    });
    expect(unset.prepared).toBeUndefined();
    expect(unset.board.tasks[0]?.assigneeProjectId).toBeUndefined();

    const noDefault = prepareNextClaim({
      board: {
        ...createEmptyBoard(),
        maxConcurrentRunning: 1,
        tasks: [seedCard('c', 'ready', 'Go')],
      },
      events: [],
      nowIso: NOW,
      skipCardIds: new Set(),
      boardSlug: 'ops',
    });
    expect(noDefault.prepared).toBeUndefined();
    expect(noDefault.board.tasks.find((task) => task.id === 'c')?.columnId).toBe('ready');
    expect(
      noDefault.board.tasks.find((task) => task.id === 'c')?.assigneeProjectId,
    ).toBeUndefined();
  });
});

describe('dispatch readiness service', () => {
  function appOf() {
    const files = new Map<string, string>();
    const app = createServiceApp({
      dataDir: 'unused',
      token: 'secret',
      port: 0,
      nowIso: () => NOW,
      newId: () => 'id-1',
      prCompletionChecks: createUnavailablePrCompletionChecksPort(),
      emit: async () => undefined,
      readFile: async (path) => files.get(path),
      writeFile: async (path, content) => {
        files.set(path, content);
      },
      renameFile: async (from, to) => {
        const content = files.get(from);
        if (content === undefined) {
          throw new Error(`Missing file: ${from}`);
        }
        files.delete(from);
        files.set(to, content);
      },
    });
    files.set(
      'unused/board-document.json',
      JSON.stringify({
        board: serializeBoardState(boardOf(seedCard('c1', 'ready', 'Go'))),
        events: [],
      }),
    );
    return app;
  }

  test('unset cap route and settings wire', async () => {
    const app = appOf();
    const idle = await app.handle({
      method: 'GET',
      path: '/v1/boards/default/dispatch-idle',
      headers: auth,
    });
    expect(idle.status).toBe(200);
    expect(idle.body).toEqual({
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
    });

    const blank = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'setBoardDispatcherSettings', input: { defaultProjectId: '   ' } },
      },
    });
    expect(blank.status).toBe(400);

    const saved = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'setBoardDispatcherSettings', input: { defaultProjectId: 'p1' } },
      },
    });
    expect(saved.status).toBe(200);
    const again = await app.handle({
      method: 'GET',
      path: '/v1/document',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    expect(again.status).toBe(200);
    const document = again.body as { board: { defaultProjectId?: string } };
    expect(document.board.defaultProjectId).toBe('p1');
  });
});
