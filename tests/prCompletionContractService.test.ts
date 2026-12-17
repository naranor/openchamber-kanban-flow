import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  BOARD_COLUMNS,
  type BoardEvent,
  type BoardState,
  type ColumnId,
  type TaskCard,
} from '../src/domain/index.ts';
import { createServiceApp } from '../src/service/app.ts';
import {
  createUnavailablePrCompletionChecksPort,
  type PrChecksQuery,
  type PrChecksRead,
  type PrCompletionChecksPort,
  PR_CHECKS_INACCESSIBLE_REASON,
} from '../src/service/prCompletionChecks.ts';
import { serializeBoardCatalog } from '../src/store/index.ts';

const auth = { authorization: 'Bearer secret' };
const NOW = '2026-12-05T12:00:00.000Z';
const GREEN_URL = 'https://github.com/acme/app/pull/3';
const BOUND_URL = 'https://github.com/acme/app/pull/1';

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

function seed(id: string, columnId: ColumnId, extra: Partial<TaskCard> = {}): TaskCard {
  return {
    id,
    title: id,
    description: '',
    columnId,
    createdAtIso: NOW,
    updatedAtIso: NOW,
    triageSpecified: true,
    ...extra,
  };
}

function boardOf(...tasks: TaskCard[]): BoardState {
  return { columns: BOARD_COLUMNS, tasks };
}

function catalogOf(
  boards: Array<{ slug: string; board: BoardState; events?: readonly BoardEvent[] }>,
) {
  return {
    boards: boards.map((entry) => ({
      slug: entry.slug,
      name: entry.slug,
      description: '',
      board: entry.board,
      events: entry.events ?? [],
    })),
  };
}

function fakePort(
  impl: (query: PrChecksQuery) => Promise<PrChecksRead> | PrChecksRead,
): PrCompletionChecksPort & { queries: PrChecksQuery[] } {
  const queries: PrChecksQuery[] = [];
  return {
    acceptsContracts: true,
    queries,
    async readRequiredChecks(query) {
      queries.push(query);
      return impl(query);
    },
  };
}

function appOf(
  board: BoardState,
  overrides: Partial<{
    prCompletionChecks: PrCompletionChecksPort;
    nowIso: () => string;
    newId: () => string;
    boards: Array<{ slug: string; board: BoardState; events?: readonly BoardEvent[] }>;
  }> = {},
) {
  const memory = memoryFiles();
  const emits: Array<{ topic: string; data: { at: string } }> = [];
  const app = createServiceApp({
    dataDir: 'unused',
    token: 'secret',
    port: 0,
    nowIso: overrides.nowIso ?? (() => NOW),
    newId: overrides.newId ?? (() => 'created'),
    prCompletionChecks: overrides.prCompletionChecks ?? createUnavailablePrCompletionChecksPort(),
    emit: async (topic, data) => {
      emits.push({ topic, data });
    },
    readFile: memory.readFile,
    writeFile: memory.writeFile,
    renameFile: memory.renameFile,
  });
  memory.files.set(
    'unused/board-document.json',
    JSON.stringify(
      serializeBoardCatalog(catalogOf(overrides.boards ?? [{ slug: 'default', board }])),
    ),
  );
  return { app, memory, emits };
}

async function apply(
  app: ReturnType<typeof createServiceApp>,
  type: string,
  input: Record<string, unknown>,
  boardSlug = 'default',
) {
  return app.handle({
    method: 'POST',
    path: '/v1/apply',
    headers: auth,
    body: { boardSlug, command: { type, input } },
  });
}

function parseDoc(memory: { files: Map<string, string> }) {
  const raw = memory.files.get('unused/board-document.json');
  if (raw === undefined) {
    throw new Error('missing document');
  }
  return JSON.parse(raw) as {
    boards: Array<{
      slug: string;
      board: BoardState;
      events: Array<{ kind: string; reason?: string; checkLinks?: unknown[] }>;
    }>;
  };
}

function cardOn(memory: { files: Map<string, string> }, id: string, slug = 'default') {
  const doc = parseDoc(memory);
  const entry = doc.boards.find((board) => board.slug === slug);
  return entry?.board.tasks.find((task) => task.id === id);
}

describe('pr completion contract service', () => {
  test('APPLY_TYPES length 36 omits recordPrCompletionRejected; port required', () => {
    const source = readFileSync('src/service/app.ts', 'utf8');
    const match = source.match(/const APPLY_TYPES = \[([\s\S]*?)\] as const;/);
    const types = [...(match?.[1] ?? '').matchAll(/'([^']+)'/g)].map((entry) => entry[1]);
    expect(types).toHaveLength(45);
    expect(types).not.toContain('recordPrCompletionRejected');
    expect(source).toMatch(/readonly prCompletionChecks: PrCompletionChecksPort/);
    expect(source).not.toMatch(/prCompletionChecks\s*\?\?/);
    const main = readFileSync('src/service/main.ts', 'utf8');
    expect(main).toContain('createUnavailablePrCompletionChecksPort');
  });

  test('unavailable adapter always inaccessible with empty checkLinks', async () => {
    const port = createUnavailablePrCompletionChecksPort();
    await expect(port.readRequiredChecks({ kind: 'repo', owner: 'a', repo: 'b' })).resolves.toEqual(
      {
        status: 'inaccessible',
        reason: PR_CHECKS_INACCESSIBLE_REASON,
        checkLinks: [],
      },
    );
  });

  test('empty contract skips port; ordinary complete succeeds', async () => {
    const port = fakePort(async () => {
      throw new Error('should not call');
    });
    const { app, memory, emits } = appOf(boardOf(seed('c1', 'review')), {
      prCompletionChecks: port,
    });
    emits.length = 0;
    const response = await apply(app, 'approveReview', { id: 'c1', summary: 'done' });
    expect(response.status).toBe(200);
    expect(port.queries).toEqual([]);
    expect(cardOn(memory, 'c1')?.columnId).toBe('done');
    expect(emits).toHaveLength(1);
  });

  test('unbound URL contract queries contract-url and binds on green', async () => {
    const port = fakePort(async () => ({ status: 'green', prUrl: GREEN_URL }));
    const contract = 'https://github.com/acme/app/pull/2';
    const { app, memory } = appOf(
      boardOf(seed('c1', 'review', { prCompletionContract: contract })),
      { prCompletionChecks: port },
    );
    const response = await apply(app, 'approveReview', { id: 'c1', summary: 'ship' });
    expect(response.status).toBe(200);
    expect(port.queries).toEqual([{ kind: 'contract-url', url: contract }]);
    expect(cardOn(memory, 'c1')?.columnId).toBe('done');
    expect(cardOn(memory, 'c1')?.prBoundUrl).toBe(GREEN_URL);
  });

  test('unbound owner/repo queries repo and binds prUrl', async () => {
    const port = fakePort(async () => ({
      status: 'green',
      prUrl: 'https://github.com/acme/app/pull/9',
    }));
    const { app, memory } = appOf(
      boardOf(seed('c1', 'review', { prCompletionContract: 'acme/app' })),
      { prCompletionChecks: port },
    );
    const response = await apply(app, 'approveReview', { id: 'c1', summary: 'ship' });
    expect(response.status).toBe(200);
    expect(port.queries).toEqual([{ kind: 'repo', owner: 'acme', repo: 'app' }]);
    expect(cardOn(memory, 'c1')?.prBoundUrl).toBe('https://github.com/acme/app/pull/9');
  });

  test('later green keeps sticky bind; bound-url query preferred', async () => {
    const port = fakePort(async () => ({
      status: 'green',
      prUrl: 'https://github.com/acme/app/pull/99',
    }));
    const { app, memory } = appOf(
      boardOf(
        seed('c1', 'review', {
          prCompletionContract: 'other/repo',
          prBoundUrl: BOUND_URL,
        }),
      ),
      { prCompletionChecks: port },
    );
    const response = await apply(app, 'approveReview', { id: 'c1', summary: 'ship' });
    expect(response.status).toBe(200);
    expect(port.queries).toEqual([{ kind: 'bound-url', url: BOUND_URL }]);
    expect(cardOn(memory, 'c1')?.columnId).toBe('done');
    expect(cardOn(memory, 'c1')?.prBoundUrl).toBe(BOUND_URL);
  });

  test('rejected journals emit 400 and keeps column; non-empty checkLinks', async () => {
    const links = [{ name: 'ci', url: 'https://example.com/ci', state: 'pending' }];
    const port = fakePort(async () => ({
      status: 'rejected',
      reason: 'checks pending',
      checkLinks: links,
    }));
    const { app, memory, emits } = appOf(
      boardOf(seed('c1', 'review', { prCompletionContract: 'acme/app' })),
      { prCompletionChecks: port },
    );
    emits.length = 0;
    const before = memory.files.get('unused/board-document.json');
    const response = await apply(app, 'approveReview', { id: 'c1', summary: 'ship' });
    expect(response).toEqual({ status: 400, body: { error: 'checks pending' } });
    expect(cardOn(memory, 'c1')?.columnId).toBe('review');
    expect(cardOn(memory, 'c1')?.prBoundUrl).toBeUndefined();
    const doc = parseDoc(memory);
    const events = doc.boards[0]?.events ?? [];
    expect(events.some((event) => event.kind === 'card.pr_completion_rejected')).toBe(true);
    expect(
      events.find((event) => event.kind === 'card.pr_completion_rejected')?.checkLinks,
    ).toEqual(links);
    expect(memory.files.get('unused/board-document.json')).not.toEqual(before);
    expect(emits).toHaveLength(1);
  });

  test('inaccessible via unavailable port; invalid green.prUrl; port throw', async () => {
    const unavailable = appOf(boardOf(seed('c1', 'review', { prCompletionContract: 'acme/app' })));
    const blocked = await apply(unavailable.app, 'approveReview', { id: 'c1', summary: 'x' });
    expect(blocked).toEqual({
      status: 400,
      body: { error: PR_CHECKS_INACCESSIBLE_REASON },
    });
    expect(cardOn(unavailable.memory, 'c1')?.columnId).toBe('review');

    const badGreen = fakePort(async () => ({ status: 'green', prUrl: '' }));
    const bad = appOf(boardOf(seed('c1', 'review', { prCompletionContract: 'acme/app' })), {
      prCompletionChecks: badGreen,
    });
    const badResponse = await apply(bad.app, 'approveReview', { id: 'c1', summary: 'x' });
    expect(badResponse).toEqual({
      status: 400,
      body: { error: PR_CHECKS_INACCESSIBLE_REASON },
    });
    expect(cardOn(bad.memory, 'c1')?.prBoundUrl).toBeUndefined();

    const throwing = fakePort(async () => {
      throw new Error('network');
    });
    const boom = appOf(boardOf(seed('c1', 'review', { prCompletionContract: 'acme/app' })), {
      prCompletionChecks: throwing,
    });
    const boomResponse = await apply(boom.app, 'approveReview', { id: 'c1', summary: 'x' });
    expect(boomResponse).toEqual({
      status: 400,
      body: { error: PR_CHECKS_INACCESSIBLE_REASON },
    });
  });

  test('maps non-success and closed/merged to rejected without bind', async () => {
    for (const reason of [
      'missing',
      'pending',
      'failed',
      'cancelled',
      'stale',
      'unread',
      'merged',
      'closed',
    ]) {
      const port = fakePort(async () => ({
        status: 'rejected' as const,
        reason,
        checkLinks: [{ name: 'ci', url: 'https://example.com/ci', state: reason }],
      }));
      const { app, memory } = appOf(
        boardOf(seed('c1', 'review', { prCompletionContract: 'acme/app' })),
        { prCompletionChecks: port },
      );
      const response = await apply(app, 'approveReview', { id: 'c1', summary: 'x' });
      expect(response.status).toBe(400);
      expect(cardOn(memory, 'c1')?.columnId).toBe('review');
      expect(cardOn(memory, 'c1')?.prBoundUrl).toBeUndefined();
    }
  });

  test('repo zero and ambiguous reasons', async () => {
    const none = fakePort(async () => ({
      status: 'rejected',
      reason: 'No open pull request for owner/repo',
      checkLinks: [{ name: 'repo', url: 'https://example.com', state: 'none' }],
    }));
    const noneApp = appOf(boardOf(seed('c1', 'review', { prCompletionContract: 'acme/app' })), {
      prCompletionChecks: none,
    });
    expect(await apply(noneApp.app, 'approveReview', { id: 'c1', summary: 'x' })).toEqual({
      status: 400,
      body: { error: 'No open pull request for owner/repo' },
    });

    const many = fakePort(async () => ({
      status: 'rejected',
      reason: 'Ambiguous open pull requests for owner/repo',
      checkLinks: [{ name: 'repo', url: 'https://example.com', state: 'many' }],
    }));
    const manyApp = appOf(boardOf(seed('c1', 'review', { prCompletionContract: 'acme/app' })), {
      prCompletionChecks: many,
    });
    const response = await apply(manyApp.app, 'approveReview', { id: 'c1', summary: 'x' });
    expect(response).toEqual({
      status: 400,
      body: { error: 'Ambiguous open pull requests for owner/repo' },
    });
    expect(cardOn(manyApp.memory, 'c1')?.prBoundUrl).toBeUndefined();
  });

  test('approveReview is gated; reject to triage skips; already-in-done move skips port', async () => {
    const port = fakePort(async () => ({
      status: 'rejected',
      reason: 'blocked',
      checkLinks: [{ name: 'ci', url: 'https://example.com/ci', state: 'failed' }],
    }));
    const gated = appOf(boardOf(seed('c1', 'review', { prCompletionContract: 'acme/app' })), {
      prCompletionChecks: port,
    });
    const toDone = await apply(gated.app, 'approveReview', { id: 'c1', summary: 'ship' });
    expect(toDone.status).toBe(400);
    expect(port.queries).toHaveLength(1);
    expect(cardOn(gated.memory, 'c1')?.columnId).toBe('review');

    const skip = fakePort(async () => {
      throw new Error('no');
    });
    const todoApp = appOf(boardOf(seed('c1', 'review', { prCompletionContract: 'acme/app' })), {
      prCompletionChecks: skip,
    });
    const toTodo = await apply(todoApp.app, 'rejectReview', {
      id: 'c1',
      columnId: 'triage',
      reason: 'send back',
    });
    expect(toTodo.status).toBe(200);
    expect(cardOn(todoApp.memory, 'c1')?.columnId).toBe('triage');
    expect(skip.queries).toEqual([]);

    const already = fakePort(async () => {
      throw new Error('no');
    });
    const doneApp = appOf(
      boardOf(
        seed('c1', 'done', {
          prCompletionContract: 'acme/app',
          completionSummary: 'done',
        }),
      ),
      { prCompletionChecks: already },
    );
    const again = await apply(doneApp.app, 'moveCard', { id: 'c1', columnId: 'done' });
    expect(again.status).toBe(400);
    expect((again.body as { error: string }).error).toContain('Card already in column');
    expect(already.queries).toEqual([]);
  });

  test('re-complete already-done reject stays done with journal', async () => {
    const port = fakePort(async () => ({
      status: 'rejected',
      reason: 'failed',
      checkLinks: [{ name: 'ci', url: 'https://example.com/ci', state: 'failed' }],
    }));
    const { app, memory } = appOf(
      boardOf(
        seed('c1', 'done', {
          prCompletionContract: 'acme/app',
          prBoundUrl: BOUND_URL,
          completionSummary: 'earlier',
        }),
      ),
      { prCompletionChecks: port },
    );
    const response = await apply(app, 'completeCard', { id: 'c1', summary: 'again' });
    expect(response.status).toBe(400);
    expect(cardOn(memory, 'c1')?.columnId).toBe('done');
    expect(cardOn(memory, 'c1')?.prBoundUrl).toBe(BOUND_URL);
    expect(
      parseDoc(memory).boards[0]?.events.some(
        (event) => event.kind === 'card.pr_completion_rejected',
      ),
    ).toBe(true);
  });

  test('open parents do not block approve; goal mismatch skips; goal match + inaccessible journals', async () => {
    const port = fakePort(async () => {
      throw new Error('no');
    });
    const parents = appOf(
      boardOf(
        seed('parent', 'todo'),
        seed('child', 'review', {
          workReport: 'shipped',
          parentIds: ['parent'],
        }),
      ),
      { prCompletionChecks: port },
    );
    const approved = await apply(parents.app, 'approveReview', { id: 'child', summary: 'x' });
    expect(approved.status).toBe(200);
    expect(port.queries).toEqual([]);
    expect(cardOn(parents.memory, 'child')?.columnId).toBe('done');

    const goalSkip = fakePort(async () => {
      throw new Error('no');
    });
    const goalApp = appOf(
      boardOf(
        seed('g1', 'review', {
          goal: true,
          prCompletionContract: 'acme/app',
        }),
      ),
      { prCompletionChecks: goalSkip },
    );
    const mismatch = await apply(goalApp.app, 'approveReview', { id: 'g1', summary: 'x' });
    expect(mismatch).toEqual({ status: 400, body: { error: 'Goal judge match required' } });
    expect(goalSkip.queries).toEqual([]);

    const matchPort = fakePort(async () => ({
      status: 'inaccessible',
      reason: PR_CHECKS_INACCESSIBLE_REASON,
      checkLinks: [],
    }));
    const matchApp = appOf(
      boardOf(
        seed('g2', 'review', {
          goal: true,
          goalJudgeStatus: 'match',
          prCompletionContract: 'acme/app',
        }),
      ),
      { prCompletionChecks: matchPort },
    );
    const inaccessible = await apply(matchApp.app, 'approveReview', { id: 'g2', summary: 'x' });
    expect(inaccessible.status).toBe(400);
    expect(matchPort.queries).toHaveLength(1);
    expect(
      parseDoc(matchApp.memory).boards[0]?.events.some(
        (event) => event.kind === 'card.pr_completion_rejected',
      ),
    ).toBe(true);
  });

  test('blank summary and ordinary reject write nothing; contracted running reject no close', async () => {
    const port = fakePort(async () => {
      throw new Error('no');
    });
    const blank = appOf(boardOf(seed('c1', 'running', { prCompletionContract: 'acme/app' })), {
      prCompletionChecks: port,
    });
    const before = blank.memory.files.get('unused/board-document.json');
    blank.emits.length = 0;
    const empty = await apply(blank.app, 'completeCard', { id: 'c1', summary: '   ' });
    expect(empty.status).toBe(400);
    expect(port.queries).toEqual([]);
    expect(blank.memory.files.get('unused/board-document.json')).toEqual(before);
    expect(blank.emits).toEqual([]);

    const ordinary = appOf(boardOf(seed('c1', 'review')), { prCompletionChecks: port });
    const snap = ordinary.memory.files.get('unused/board-document.json');
    ordinary.emits.length = 0;
    const badTitle = await apply(ordinary.app, 'updateCard', {
      id: 'missing',
      title: 'x',
      description: '',
      priorityText: '',
    });
    expect(badTitle.status).toBe(404);
    expect(ordinary.memory.files.get('unused/board-document.json')).toEqual(snap);
    expect(ordinary.emits).toEqual([]);

    const rejectPort = fakePort(async () => ({
      status: 'inaccessible',
      reason: PR_CHECKS_INACCESSIBLE_REASON,
      checkLinks: [],
    }));
    const running = appOf(
      boardOf(
        seed('c1', 'running', {
          prCompletionContract: 'acme/app',
          assigneeProjectId: 'p',
          assigneeSessionId: 's',
          runAttempts: [
            {
              startedAtIso: NOW,
              sessionId: 's',
            },
          ],
        }),
      ),
      { prCompletionChecks: rejectPort },
    );
    const response = await apply(running.app, 'completeCard', { id: 'c1', summary: 'x' });
    expect(response.status).toBe(400);
    const card = cardOn(running.memory, 'c1');
    expect(card?.columnId).toBe('running');
    expect(card?.completionSummary).toBeUndefined();
    expect(card?.runAttempts?.[0]?.endedAtIso).toBeUndefined();
  });

  test('create/update wire forbids PR keys incorrectly; update spreads contract; show omits unset', async () => {
    const { app, memory } = appOf(boardOf(seed('c1', 'todo')));
    expect(
      await apply(app, 'createCard', {
        title: 'x',
        columnId: 'todo',
        prCompletionContract: 'acme/app',
      }),
    ).toEqual({ status: 400, body: { error: 'Invalid apply wire' } });
    expect(
      await apply(app, 'createCard', {
        title: 'x',
        columnId: 'todo',
        prBoundUrl: GREEN_URL,
      }),
    ).toEqual({ status: 400, body: { error: 'Invalid apply wire' } });
    expect(
      await apply(app, 'updateCard', {
        id: 'c1',
        title: 'c1',
        description: '',
        priorityText: '',
        prBoundUrl: GREEN_URL,
      }),
    ).toEqual({ status: 400, body: { error: 'Invalid apply wire' } });

    const denied = await apply(app, 'updateCard', {
      id: 'c1',
      title: 'c1',
      description: '',
      priorityText: '',
      prCompletionContract: 'acme/app',
    });
    expect(denied).toEqual({
      status: 400,
      body: { error: 'Pull request completion checks are not available' },
    });
    expect(cardOn(memory, 'c1')?.prCompletionContract).toBeUndefined();

    const cleared = appOf(
      boardOf(
        seed('c1', 'todo', {
          prCompletionContract: 'acme/app',
          prBoundUrl: BOUND_URL,
        }),
      ),
    );
    const clear = await apply(cleared.app, 'updateCard', {
      id: 'c1',
      title: 'c1',
      description: '',
      priorityText: '',
      prCompletionContract: null,
    });
    expect(clear.status).toBe(200);
    expect(cardOn(cleared.memory, 'c1')?.prCompletionContract).toBeUndefined();
    expect(cardOn(cleared.memory, 'c1')?.prBoundUrl).toBeUndefined();

    const working = appOf(boardOf(seed('c1', 'todo')), {
      prCompletionChecks: fakePort(async () => {
        throw new Error('unused');
      }),
    });
    const updated = await apply(working.app, 'updateCard', {
      id: 'c1',
      title: 'c1',
      description: '',
      priorityText: '',
      prCompletionContract: 'acme/app',
    });
    expect(updated.status).toBe(200);
    expect(cardOn(working.memory, 'c1')?.prCompletionContract).toBe('acme/app');

    const showUnset = await working.app.handle({
      method: 'GET',
      path: '/v1/cards/c1',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    expect(showUnset.status).toBe(200);
    expect('prCompletionContract' in (showUnset.body as object)).toBe(true);
    expect('prBoundUrl' in (showUnset.body as object)).toBe(false);
    const parents = (showUnset.body as { parents: unknown[] }).parents;
    for (const parent of parents) {
      expect('prCompletionContract' in (parent as object)).toBe(false);
      expect('prBoundUrl' in (parent as object)).toBe(false);
    }

    const withBoth = appOf(
      boardOf(
        seed('c1', 'todo', {
          prCompletionContract: 'acme/app',
          prBoundUrl: BOUND_URL,
        }),
      ),
    );
    const show = await withBoth.app.handle({
      method: 'GET',
      path: '/v1/cards/c1',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    expect(show.body).toMatchObject({
      prCompletionContract: 'acme/app',
      prBoundUrl: BOUND_URL,
    });
  });

  test('swarm create-as-done skips port; multi-board isolation', async () => {
    const port = fakePort(async () => {
      throw new Error('no');
    });
    let n = 0;
    const swarm = appOf(boardOf(), {
      prCompletionChecks: port,
      newId: () => `id-${++n}`,
    });
    const response = await apply(swarm.app, 'applySwarmTemplate', {
      rootTitle: 'Root',
      rootDescription: 'Shared plan',
      workers: [
        { title: 'W1', assigneeProjectId: 'p1' },
        { title: 'W2', assigneeProjectId: 'p2' },
      ],
      verifier: { title: 'Verifier', assigneeProjectId: 'proj-v' },
      assembler: { title: 'Assembler', assigneeProjectId: 'proj-a' },
    });
    expect(response.status).toBe(200);
    expect(port.queries).toEqual([]);

    const multiPort = fakePort(async () => ({
      status: 'rejected',
      reason: 'blocked',
      checkLinks: [{ name: 'ci', url: 'https://example.com/ci', state: 'failed' }],
    }));
    const multi = appOf(boardOf(), {
      prCompletionChecks: multiPort,
      boards: [
        {
          slug: 'default',
          board: boardOf(seed('a', 'review', { prCompletionContract: 'acme/app' })),
        },
        {
          slug: 'other',
          board: boardOf(seed('b', 'review', { prCompletionContract: 'acme/app' })),
        },
      ],
    });
    await apply(multi.app, 'approveReview', { id: 'a', summary: 'x' }, 'default');
    expect(cardOn(multi.memory, 'a', 'default')?.columnId).toBe('review');
    expect(cardOn(multi.memory, 'b', 'other')?.columnId).toBe('review');
    expect(parseDoc(multi.memory).boards.find((board) => board.slug === 'other')?.events).toEqual(
      [],
    );
  });
});
