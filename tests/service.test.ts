import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { BOARD_COLUMNS, createEmptyBoard } from '../src/domain/index.ts';
import { createServiceApp } from '../src/service/app.ts';
import { createUnavailablePrCompletionChecksPort } from '../src/service/prCompletionChecks.ts';
import { serializeBoardState } from '../src/store/index.ts';
import { boardOf, boardWithLabel, seedCard } from './support/host.ts';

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

function appOf(
  overrides: Partial<{
    token: string;
    nowIso: () => string;
    newId: () => string;
    emit: (topic: string, data: { at: string }) => Promise<void>;
  }> = {},
) {
  const memory = memoryFiles();
  const emits: Array<{ topic: string; data: { at: string } }> = [];
  const app = createServiceApp({
    dataDir: 'unused',
    token: overrides.token ?? 'secret',
    port: 0,
    nowIso: overrides.nowIso ?? (() => 'T'),
    newId: overrides.newId ?? (() => 'id-1'),
    prCompletionChecks: createUnavailablePrCompletionChecksPort(),
    emit:
      overrides.emit ??
      (async (topic, data) => {
        emits.push({ topic, data });
      }),
    readFile: memory.readFile,
    writeFile: memory.writeFile,
    renameFile: memory.renameFile,
  });
  return { app, memory, emits };
}

const auth = { authorization: 'Bearer secret' };

describe('kanban board service', () => {
  test('requires bearer authentication on health, document, apply, and migrate', async () => {
    const { app } = appOf();
    for (const path of ['/health', '/v1/document', '/v1/apply', '/v1/migrate', '/session-events']) {
      const method = path === '/health' || path === '/v1/document' ? 'GET' : 'POST';
      const response = await app.handle({ method, path, headers: {} });
      expect(response.status).toBe(401);
    }
  });

  test('health succeeds with bearer and source binds listen contract helpers', async () => {
    const { app } = appOf();
    const response = await app.handle({ method: 'GET', path: '/health', headers: auth });
    expect(response).toEqual({ status: 200, body: { ok: true } });
    const listenSrc = readFileSync('src/service/main.ts', 'utf8');
    const appSrc = readFileSync('src/service/app.ts', 'utf8');
    expect(listenSrc).toContain("server.listen(options.port, '127.0.0.1'");
    expect(listenSrc).toContain('listen.json');
    expect(listenSrc).toContain('OPENCHAMBER_SERVICE_PORT');
    expect(listenSrc).toContain('OPENCHAMBER_SERVICE_TOKEN');
    expect(listenSrc).not.toContain('GUEST_STORAGE_VALUE_BYTES');
    expect(appSrc).not.toContain('GUEST_STORAGE_VALUE_BYTES');
    expect(appSrc.split('async function writeDocument').length - 1).toBe(1);
  });

  test('returns missing document without creating it', async () => {
    const { app, memory, emits } = appOf();
    const response = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'heartbeatCard', input: { id: 'a' } },
      },
    });
    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: 'Board document is missing; open the board once to migrate',
    });
    expect(memory.files.size).toBe(0);
    expect(emits).toEqual([]);
    expect(createEmptyBoard().tasks).toEqual([]);
  });

  test('document 404/200 and show JSON parent completionSummary matrix', async () => {
    const { app, memory } = appOf();
    const missing = await app.handle({
      method: 'GET',
      path: '/v1/document',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    expect(missing.status).toBe(404);

    const board = boardWithLabel(
      'Ann',
      seedCard('child', 'todo', 'Child', undefined, undefined, ['done-p', 'open-p']),
      { ...seedCard('done-p', 'done', 'Done parent'), completionSummary: 'shipped' },
      seedCard('open-p', 'todo', 'Open parent'),
    );
    memory.files.set(
      'unused/board-document.json',
      JSON.stringify({ board: serializeBoardState(board), events: [] }),
    );
    const document = await app.handle({
      method: 'GET',
      path: '/v1/document',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    expect(document.status).toBe(200);

    const show = await app.handle({
      method: 'GET',
      path: '/v1/cards/child',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    expect(show.status).toBe(200);
    expect(show.body).toEqual({
      id: 'child',
      title: 'Child',
      description: '',
      status: 'todo',
      comments: [],
      parentIds: ['done-p', 'open-p'],
      parents: [
        {
          id: 'done-p',
          title: 'Done parent',
          columnId: 'done',
          completionSummary: 'shipped',
          lastCompletedRun: { summary: 'shipped' },
        },
        { id: 'open-p', title: 'Open parent', columnId: 'todo' },
      ],
    });

    const missingCard = await app.handle({
      method: 'GET',
      path: '/v1/cards/missing',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    expect(missingCard.status).toBe(404);
  });

  test('show JSON lists direct children without report bodies', async () => {
    const { app, memory } = appOf();
    const board = boardWithLabel(
      'Ann',
      seedCard('p', 'todo', 'Parent'),
      {
        ...seedCard('c1', 'done', 'Alpha', undefined, undefined, ['p']),
        workReport: 'secret-a',
      },
      {
        ...seedCard('c2', 'todo', 'Beta', undefined, undefined, ['p']),
        workReport: 'secret-b',
      },
    );
    memory.files.set(
      'unused/board-document.json',
      JSON.stringify({ board: serializeBoardState(board), events: [] }),
    );
    const showParent = await app.handle({
      method: 'GET',
      path: '/v1/cards/p',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    expect(showParent.status).toBe(200);
    const parentBody = showParent.body as {
      readonly children?: readonly {
        readonly id: string;
        readonly title: string;
        readonly columnId: string;
        readonly workReport?: string;
      }[];
    };
    expect(parentBody.children).toEqual([
      { id: 'c1', title: 'Alpha', columnId: 'done' },
      { id: 'c2', title: 'Beta', columnId: 'todo' },
    ]);
    expect(parentBody.children?.[0]).not.toHaveProperty('workReport');

    const showChild = await app.handle({
      method: 'GET',
      path: '/v1/cards/c1',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    expect(showChild.status).toBe(200);
    expect(showChild.body).toMatchObject({
      id: 'c1',
      workReport: 'secret-a',
    });
    expect(showChild.body).not.toHaveProperty('children');
  });

  test('migrate empty candidates, rejects partial board-only, exclusive create, emit once', async () => {
    const first = appOf();
    const empty = await first.app.handle({
      method: 'POST',
      path: '/v1/migrate',
      headers: auth,
      body: {},
    });
    expect(empty.status).toBe(200);
    expect(first.emits).toEqual([{ topic: 'kanban-flow.board-changed', data: { at: 'T' } }]);

    for (const events of [null, []]) {
      const run = appOf();
      const response = await run.app.handle({
        method: 'POST',
        path: '/v1/migrate',
        headers: auth,
        body: { events },
      });
      expect(response.status).toBe(200);
      expect(run.emits).toHaveLength(1);
    }

    const partial = appOf();
    const rejected = await partial.app.handle({
      method: 'POST',
      path: '/v1/migrate',
      headers: auth,
      body: { board: serializeBoardState(boardOf(seedCard('a', 'todo'))) },
    });
    expect(rejected.status).toBe(400);
    expect(partial.memory.files.size).toBe(0);
    expect(partial.emits).toEqual([]);

    const race = appOf();
    const [one, two] = await Promise.all([
      race.app.handle({ method: 'POST', path: '/v1/migrate', headers: auth, body: {} }),
      race.app.handle({ method: 'POST', path: '/v1/migrate', headers: auth, body: {} }),
    ]);
    expect(one.status).toBe(200);
    expect(two.status).toBe(200);
    expect(race.emits).toHaveLength(1);
    expect(race.memory.files.size).toBe(1);
  });

  test('apply allowlist, wire guards, mutex, human move to done without summary', async () => {
    const { app, memory, emits } = appOf({
      nowIso: () => 'NOW',
      newId: () => 'created-1',
    });
    await app.handle({ method: 'POST', path: '/v1/migrate', headers: auth, body: {} });
    emits.length = 0;

    const unknown = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: { boardSlug: 'default', command: { type: 'nope', input: {} } },
    });
    expect(unknown.status).toBe(400);

    const withNow = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'createCard', input: { title: 'A', columnId: 'todo', nowIso: 'X' } },
      },
    });
    expect(withNow.status).toBe(400);

    const withId = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'createCard', input: { id: 'x', title: 'A', columnId: 'todo' } },
      },
    });
    expect(withId.status).toBe(400);

    const created = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'createCard', input: { title: 'A', columnId: 'todo' } },
      },
    });
    expect(created.status).toBe(200);
    expect(created.body).toMatchObject({
      board: { tasks: [{ id: 'created-1', title: 'A', columnId: 'ready', updatedAtIso: 'NOW' }] },
      events: [{ kind: 'card.created', cardId: 'created-1', columnId: 'todo', timestamp: 'NOW' }],
    });

    const moved = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'moveCard', input: { id: 'created-1', columnId: 'triage' } },
      },
    });
    expect(moved.status).toBe(200);
    expect(
      (moved.body as { board: { tasks: Array<{ columnId: string }> } }).board.tasks[0]?.columnId,
    ).toBe('triage');

    const sessionMissing = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'startCardSession',
          input: { id: 'created-1', projectId: 'p1', sessionId: 's1', nowIso: 'X' },
        },
      },
    });
    expect(sessionMissing.status).toBe(400);

    const [left, right] = await Promise.all([
      app.handle({
        method: 'POST',
        path: '/v1/apply',
        headers: auth,
        body: {
          boardSlug: 'default',
          command: { type: 'heartbeatCard', input: { id: 'created-1' } },
        },
      }),
      app.handle({
        method: 'POST',
        path: '/v1/apply',
        headers: auth,
        body: {
          boardSlug: 'default',
          command: { type: 'addAgentComment', input: { id: 'created-1', author: 'A', text: 'hi' } },
        },
      }),
    ]);
    expect(left.status).toBe(200);
    expect(right.status).toBe(200);
    expect(emits.every((entry) => entry.topic === 'kanban-flow.board-changed')).toBe(true);
    expect(memory.files.has('unused/board-document.json')).toBe(true);
    expect(BOARD_COLUMNS).toHaveLength(8);
  });

  test('APPLY_TYPES allowlist includes attachment and goal commands (45 types)', () => {
    const appSrc = readFileSync('src/service/app.ts', 'utf8');
    const match = appSrc.match(/const APPLY_TYPES = \[([\s\S]*?)\] as const;/);
    expect(match).not.toBeNull();
    const types = [...(match?.[1] ?? '').matchAll(/'([^']+)'/g)].map((entry) => entry[1]);
    expect(types).toHaveLength(45);
    expect(types).toContain('applyAutonomyProfile');
    expect(types).toContain('approveReview');
    expect(types).toContain('rejectReview');
    expect(types).not.toContain('returnFromReview');
    expect(types).toContain('ensureHotspotFileCard');
    expect(types).toContain('applySwarmTemplate');
    expect(types).toContain('setMaxAttachmentBytes');
    expect(types).toContain('removeCardAttachment');
    expect(types).toContain('deleteCard');
    expect(types).toContain('deleteCards');
    expect(types).toContain('specifyTriageCard');
    expect(types).toContain('decomposeTriageCard');
    expect(types).toContain('leaveTriageToTodo');
    expect(types).toContain('setBoardAutoDecompose');
    expect(types).toContain('setBoardDispatcherSettings');
    expect(types).toContain('setCardSchedule');
    expect(types).toContain('applyGoalJudge');
    expect(types).toContain('recordGoalJudgePending');
    expect(types).toContain('retryGoalContinue');
    expect(types).toContain('clearGoalJudgePending');
  });

  test('specifyTriageCard expand, validation, and idempotent decompose notice', async () => {
    let idCounter = 0;
    const { app, memory, emits } = appOf({
      nowIso: () => 'NOW',
      newId: () => {
        idCounter += 1;
        return `child-${String(idCounter)}`;
      },
    });
    await app.handle({ method: 'POST', path: '/v1/migrate', headers: auth, body: {} });
    emits.length = 0;
    const triageCreate = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'createCard', input: { title: 'Triage', columnId: 'triage' } },
      },
    });
    const triageId = (triageCreate.body as { board: { tasks: Array<{ id: string }> } }).board
      .tasks[0]?.id;
    expect(triageId).toBeDefined();

    const blankTitle = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'specifyTriageCard',
          input: { cardId: triageId, title: '   ', description: '' },
        },
      },
    });
    expect(blankTitle.status).toBe(400);
    expect((blankTitle.body as { error: string }).error).toBe('Card title is required');

    const specify = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'specifyTriageCard',
          input: { cardId: triageId, title: 'Ready work', description: '' },
        },
      },
    });
    expect(specify.status).toBe(200);
    const specifiedBody = specify.body as {
      board: {
        tasks: Array<{ columnId: string; description: string; triageSpecified?: true }>;
      };
      events: Array<{ kind: string }>;
    };
    expect(specifiedBody.board.tasks[0]?.columnId).toBe('triage');
    expect(specifiedBody.board.tasks[0]?.triageSpecified).toBe(true);
    expect(specifiedBody.board.tasks[0]?.description).toBe('');
    expect(specifiedBody.events.some((event) => event.kind === 'card.triage_specified')).toBe(true);
    const writeCountAfterSpecify = memory.files.size;
    const emitCountAfterSpecify = emits.length;

    const left = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'leaveTriageToTodo',
          input: { id: triageId },
        },
      },
    });
    expect(left.status).toBe(200);
    expect(
      (left.body as { board: { tasks: Array<{ columnId: string }> } }).board.tasks[0]?.columnId,
    ).toBe('ready');

    const notTriage = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'specifyTriageCard',
          input: { cardId: triageId, title: 'Again', description: '' },
        },
      },
    });
    expect(notTriage.status).toBe(400);
    expect((notTriage.body as { error: string }).error).toBe(`Card is not in triage: ${triageId}`);

    const triageAgain = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'createCard', input: { title: 'Decompose me', columnId: 'triage' } },
      },
    });
    const decomposeId = (
      triageAgain.body as { board: { tasks: Array<{ id: string }> } }
    ).board.tasks.find((task) => task.id !== triageId)?.id;
    expect(decomposeId).toBeDefined();

    const decomposed = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'decomposeTriageCard',
          input: {
            cardId: decomposeId,
            kind: 'decompose',
            children: [{ title: 'Child A' }, { title: 'Child B' }],
            links: [
              { childIndex: 0, parentCardId: decomposeId },
              { childIndex: 1, parentCardId: decomposeId },
            ],
          },
        },
      },
    });
    expect(decomposed.status).toBe(200);
    const marked = (
      decomposed.body as {
        board: { tasks: Array<{ id: string; triageDecomposedChildIds?: string[] }> };
      }
    ).board.tasks.find((task) => task.id === decomposeId);
    expect(marked?.triageDecomposedChildIds).toHaveLength(2);

    const show = await app.handle({
      method: 'GET',
      path: `/v1/cards/${decomposeId}`,
      query: { boardSlug: 'default' },
      headers: auth,
    });
    expect(show.status).toBe(200);
    expect(
      (show.body as { triageDecomposedChildIds?: string[] }).triageDecomposedChildIds,
    ).toHaveLength(2);

    const beforeNoop = memory.files.get('unused/board-document.json');
    const emitBeforeNoop = emits.length;
    const noop = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'decomposeTriageCard',
          input: {
            cardId: decomposeId,
            kind: 'decompose',
            children: [{ title: 'X' }],
            links: [{ childIndex: 0, parentCardId: decomposeId }],
          },
        },
      },
    });
    expect(noop.status).toBe(200);
    expect((noop.body as { notice?: string }).notice).toBe('triage_children_already_created');
    expect(memory.files.get('unused/board-document.json')).toBe(beforeNoop);
    expect(emits.length).toBe(emitBeforeNoop);

    const autoDecompose = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'setBoardAutoDecompose', input: { enabled: true } },
      },
    });
    expect(autoDecompose.status).toBe(200);
    expect((autoDecompose.body as { board: { autoDecompose?: boolean } }).board.autoDecompose).toBe(
      true,
    );
    expect(writeCountAfterSpecify).toBeGreaterThan(0);
    expect(emitCountAfterSpecify).toBeGreaterThan(0);
  });

  test('deleteCard replaces persisted events; guest nowIso rejected', async () => {
    let counter = 0;
    const { app } = appOf({
      newId: () => {
        counter += 1;
        return `card-${String(counter)}`;
      },
    });
    await app.handle({ method: 'POST', path: '/v1/migrate', headers: auth, body: {} });
    await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'createCard', input: { title: 'A', columnId: 'todo' } },
      },
    });
    await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'createCard', input: { title: 'B', columnId: 'todo' } },
      },
    });
    const guestReject = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'deleteCard', input: { id: 'card-1', nowIso: 'T' } },
      },
    });
    expect(guestReject.status).toBe(400);
    const deleted = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'deleteCard', input: { id: 'card-1' } },
      },
    });
    expect(deleted.status).toBe(200);
    const afterDelete = deleted.body as { events: unknown[] };
    expect(afterDelete.events.some((event) => JSON.stringify(event).includes('card-1'))).toBe(
      false,
    );
    const remainingId = (deleted.body as { board: { tasks: Array<{ id: string }> } }).board.tasks[0]
      ?.id;
    expect(remainingId).toBe('card-2');
  });
});
