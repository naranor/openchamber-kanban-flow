import { describe, expect, test } from 'bun:test';
import {
  type BoardState,
  listDispatchClaimCandidates,
  listTriageClaimCandidates,
} from '../src/domain/index.ts';
import { createServiceApp } from '../src/service/app.ts';
import type { ServiceSessionControl, StartServiceSession } from '../src/service/hostSessions.ts';
import { createUnavailablePrCompletionChecksPort } from '../src/service/prCompletionChecks.ts';
import { serializeBoardCatalog } from '../src/store/index.ts';
import { boardOf, seedCard } from './support/host.ts';
import { RECOVERY_PRODUCER_IDS, reversedReport } from './support/recovery.ts';

const auth = { authorization: 'Bearer secret' };
const NOW = '2026-12-23T09:00:00.000Z';

function memoryFiles() {
  const files = new Map<string, string>();
  return {
    files,
    readFile: async (path: string) => files.get(path),
    writeFile: async (path: string, content: string, _exclusive: boolean) => {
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
  let nextId = 0;
  const starts: string[] = [];
  const sends: string[] = [];
  const startServiceSession: StartServiceSession = async (input) => {
    starts.push(input.title);
    return { sessionId: `sess-${String(starts.length)}`, directory: null };
  };
  const sessionControl = {
    lastReply: async () => null,
    send: async (_sessionId, prompt) => {
      sends.push(prompt);
    },
    stop: async () => undefined,
  } satisfies ServiceSessionControl;
  const app = createServiceApp({
    dataDir: 'unused',
    token: 'secret',
    port: 0,
    nowIso: () => NOW,
    newId: () => {
      nextId += 1;
      return `id-${String(nextId)}`;
    },
    prCompletionChecks: createUnavailablePrCompletionChecksPort(),
    sessionControl,
    startServiceSession,
    emit: async () => undefined,
    readFile: memory.readFile,
    writeFile: memory.writeFile,
    renameFile: memory.renameFile,
  });
  return { app, memory, starts, sends };
}

function catalogOf(board: BoardState, slug = 'default') {
  return {
    boards: [
      {
        slug,
        name: slug,
        description: '',
        board,
        events: [] as const,
      },
    ],
  };
}

function triageCard(sessionId: string) {
  return {
    ...seedCard('plan', 'triage', 'Plan', undefined, 'proj', undefined, sessionId),
    triageClaimId: 'claim-1',
  };
}

function observedOf(card: { id: string; columnId: string; parentIds?: readonly string[] }) {
  return {
    cardId: card.id,
    columnId: card.columnId,
    parentIds: [...(card.parentIds ?? [])],
  };
}

describe('triage session authorization', () => {
  test('session-role reports an attached triage claim', async () => {
    const { app, memory } = appOf();
    memory.files.set(
      'unused/board-document.json',
      JSON.stringify(serializeBoardCatalog(catalogOf(boardOf(triageCard('triage-1'))))),
    );
    const role = await app.handle({
      method: 'GET',
      path: '/v1/session-role',
      query: { sessionId: 'triage-1' },
      headers: auth,
    });
    expect(role.status).toBe(200);
    expect(role.body).toEqual({ kind: 'triage', boardSlug: 'default', cardId: 'plan' });
  });

  test('triage cannot write another card or board', async () => {
    const { app, memory } = appOf();
    memory.files.set(
      'unused/board-document.json',
      JSON.stringify(
        serializeBoardCatalog({
          boards: [
            {
              slug: 'default',
              name: 'default',
              description: '',
              board: boardOf(triageCard('triage-1'), seedCard('other', 'triage', 'Other')),
              events: [],
            },
            {
              slug: 'side',
              name: 'side',
              description: '',
              board: boardOf(seedCard('plan', 'triage', 'Plan')),
              events: [],
            },
          ],
        }),
      ),
    );
    const wrongTarget = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        callerSessionId: 'triage-1',
        command: {
          type: 'specifyTriageCard',
          input: { cardId: 'other', title: 'Other', description: 'x' },
        },
      },
    });
    expect(wrongTarget.status).toBe(400);
    expect(wrongTarget.body).toEqual({ error: 'Triage session cannot write this card' });
    const wrongBoard = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'side',
        callerSessionId: 'triage-1',
        command: {
          type: 'specifyTriageCard',
          input: { cardId: 'plan', title: 'Plan', description: 'x' },
        },
      },
    });
    expect(wrongBoard.status).toBe(400);
    expect(wrongBoard.body).toEqual({ error: 'Triage session cannot write this card' });
  });

  test('triage can specify the claimed card and cannot complete or move it', async () => {
    const { app, memory } = appOf();
    memory.files.set(
      'unused/board-document.json',
      JSON.stringify(serializeBoardCatalog(catalogOf(boardOf(triageCard('triage-1'))))),
    );
    const specified = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        callerSessionId: 'triage-1',
        command: {
          type: 'specifyTriageCard',
          input: { cardId: 'plan', title: 'Plan', description: 'clear' },
        },
      },
    });
    expect(specified.status).toBe(200);
    const completed = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        callerSessionId: 'triage-1',
        command: { type: 'completeCard', input: { id: 'plan', summary: 'done' } },
      },
    });
    expect(completed.status).toBe(400);
    expect(completed.body).toEqual({ error: 'Triage session cannot use this command' });
  });

  test('guest specify without a caller still applies', async () => {
    const { app, memory } = appOf();
    memory.files.set(
      'unused/board-document.json',
      JSON.stringify(serializeBoardCatalog(catalogOf(boardOf(triageCard('triage-1'))))),
    );
    const specified = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'specifyTriageCard',
          input: { cardId: 'plan', title: 'Plan', description: 'guest' },
        },
      },
    });
    expect(specified.status).toBe(200);
  });

  test('role change between lookup and write is refused', async () => {
    const { app, memory } = appOf();
    memory.files.set(
      'unused/board-document.json',
      JSON.stringify(serializeBoardCatalog(catalogOf(boardOf(triageCard('triage-1'))))),
    );
    const lookup = await app.handle({
      method: 'GET',
      path: '/v1/session-role',
      query: { sessionId: 'triage-1' },
      headers: auth,
    });
    expect(lookup.body).toEqual({ kind: 'triage', boardSlug: 'default', cardId: 'plan' });
    memory.files.set(
      'unused/board-document.json',
      JSON.stringify(
        serializeBoardCatalog(
          catalogOf(
            boardOf(
              triageCard('triage-1'),
              seedCard('own', 'running', 'Own', undefined, 'proj', undefined, 'triage-1'),
            ),
          ),
        ),
      ),
    );
    const write = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        callerSessionId: 'triage-1',
        command: {
          type: 'specifyTriageCard',
          input: { cardId: 'plan', title: 'Plan', description: 'late' },
        },
      },
    });
    expect(write.status).toBe(400);
    expect(write.body).toEqual({ error: 'Ambiguous worker session' });
  });
});

describe('triage repair decisions', () => {
  test('preliminary clarify stays in triage', async () => {
    const { app, memory } = appOf();
    memory.files.set(
      'unused/board-document.json',
      JSON.stringify(serializeBoardCatalog(catalogOf(boardOf(triageCard('triage-1'))))),
    );
    const specified = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        callerSessionId: 'triage-1',
        command: {
          type: 'specifyTriageCard',
          input: { cardId: 'plan', title: 'Plan', description: 'clear' },
        },
      },
    });
    expect(specified.status).toBe(200);
    const card = ((specified.body as { board: BoardState }).board.tasks ?? []).find(
      (task) => task.id === 'plan',
    );
    expect(card?.columnId).toBe('triage');
    expect(card?.triageSpecified).toBe(true);
    expect(card?.assigneeSessionId).toBe('triage-1');
  });

  test('finalize with zero children leaves triage without creating cards', async () => {
    const { app, memory } = appOf();
    const ready = {
      ...seedCard('plan', 'triage', 'Plan', undefined, 'proj', undefined, 'triage-1'),
      triageClaimId: 'claim-1',
      triageSpecified: true as const,
    };
    memory.files.set(
      'unused/board-document.json',
      JSON.stringify(serializeBoardCatalog(catalogOf(boardOf(ready)))),
    );
    const repaired = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        callerSessionId: 'triage-1',
        command: {
          type: 'decomposeTriageCard',
          input: {
            cardId: 'plan',
            kind: 'repair',
            claimId: 'claim-1',
            operationId: 'op-1',
            finalize: true,
            title: 'Plan',
            description: 'Corrected brief',
            evidence: 'brief was incomplete',
            observed: [observedOf(ready)],
            remove: [],
            add: [],
            children: [],
          },
        },
      },
    });
    expect(repaired.status).toBe(200);
    const board = (repaired.body as { board: BoardState }).board;
    expect(board.tasks).toHaveLength(1);
    expect(board.tasks[0]?.columnId).toBe('ready');
    expect(board.tasks[0]?.description).toBe('Corrected brief');
  });

  test('repair reverses links on a marked card', async () => {
    const { app, memory } = appOf();
    const report = {
      ...seedCard('report', 'triage', 'Assemble report', undefined, 'proj', ['p1'], 'triage-1'),
      triageClaimId: 'claim-1',
      triageDecomposedChildIds: ['p1'],
      blockReason: 'missing input',
      blockRetryCount: 1,
    };
    memory.files.set(
      'unused/board-document.json',
      JSON.stringify(
        serializeBoardCatalog(
          catalogOf(boardOf(report, seedCard('p1', 'todo', 'p1', undefined, 'proj'))),
        ),
      ),
    );
    const repaired = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        callerSessionId: 'triage-1',
        command: {
          type: 'decomposeTriageCard',
          input: {
            cardId: 'report',
            kind: 'repair',
            claimId: 'claim-1',
            operationId: 'op-2',
            evidence: 'p1 produces the missing input',
            observed: [
              observedOf(report),
              observedOf(seedCard('p1', 'todo', 'p1', undefined, 'proj')),
            ],
            remove: [{ childId: 'report', parentId: 'p1' }],
            add: [{ childId: 'p1', parentId: 'report' }],
            children: [],
          },
        },
      },
    });
    expect(repaired.status).toBe(200);
    const board = (repaired.body as { board: BoardState }).board;
    expect(board.tasks.find((task) => task.id === 'report')?.parentIds).toBeUndefined();
    expect(board.tasks.find((task) => task.id === 'p1')?.parentIds).toEqual(['report']);
    expect(board.tasks.find((task) => task.id === 'p1')?.columnId).toBe('ready');
    expect(board.tasks.find((task) => task.id === 'report')?.columnId).toBe('todo');
  });

  test('repair reuses an existing producer and adds only the missing one', async () => {
    const { app, memory } = appOf();
    const report = {
      ...seedCard('report', 'triage', 'Assemble report', undefined, 'proj', undefined, 'triage-1'),
      triageClaimId: 'claim-1',
      blockReason: 'appendix missing',
      blockRetryCount: 1,
    };
    memory.files.set(
      'unused/board-document.json',
      JSON.stringify(
        serializeBoardCatalog(
          catalogOf(boardOf(report, seedCard('p1', 'todo', 'Producer', undefined, 'proj'))),
        ),
      ),
    );
    const repaired = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        callerSessionId: 'triage-1',
        command: {
          type: 'decomposeTriageCard',
          input: {
            cardId: 'report',
            kind: 'repair',
            claimId: 'claim-1',
            operationId: 'op-3',
            evidence: 'p1 already exists; appendix is missing',
            observed: [
              observedOf(report),
              observedOf(seedCard('p1', 'todo', 'Producer', undefined, 'proj')),
            ],
            remove: [],
            add: [{ childId: 'p1', parentId: 'report' }],
            children: [
              {
                title: 'Appendix',
                description: 'Write the appendix',
                inputs: 'source notes',
                deliverable: 'appendix text',
                verification: 'appendix file exists',
              },
            ],
            childLinks: [{ childIndex: 0, parentCardId: 'report' }],
          },
        },
      },
    });
    expect(repaired.status).toBe(200);
    const board = (repaired.body as { board: BoardState }).board;
    expect(board.tasks.find((task) => task.id === 'p1')?.parentIds).toEqual(['report']);
    expect(board.tasks.some((task) => task.title === 'Appendix')).toBe(true);
    expect(board.tasks.find((task) => task.id === 'report')?.columnId).toBe('todo');
  });

  test('ordinary marked decompose stays a no-op', async () => {
    const { app, memory } = appOf();
    const marked = {
      ...seedCard('plan', 'todo', 'Plan', undefined, 'proj'),
      triageDecomposedChildIds: ['child'],
    };
    memory.files.set(
      'unused/board-document.json',
      JSON.stringify(
        serializeBoardCatalog(
          catalogOf(
            boardOf(marked, seedCard('child', 'ready', 'Child', undefined, 'proj', ['plan'])),
          ),
        ),
      ),
    );
    const replay = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'decomposeTriageCard',
          input: {
            cardId: 'plan',
            kind: 'decompose',
            children: [{ title: 'Child' }],
            links: [{ childIndex: 0, parentCardId: 'plan' }],
          },
        },
      },
    });
    expect(replay.status).toBe(200);
    expect(replay.body).toMatchObject({ notice: 'triage_children_already_created' });
  });

  test('rejects a copied assignment and a returning repair without evidence', async () => {
    const { app, memory } = appOf();
    const report = {
      ...seedCard('report', 'triage', 'Assemble report', undefined, 'proj', undefined, 'triage-1'),
      description: 'Write the report',
      triageClaimId: 'claim-1',
      blockReason: 'missing input',
      blockRetryCount: 1,
    };
    memory.files.set(
      'unused/board-document.json',
      JSON.stringify(serializeBoardCatalog(catalogOf(boardOf(report)))),
    );
    const copied = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        callerSessionId: 'triage-1',
        command: {
          type: 'decomposeTriageCard',
          input: {
            cardId: 'report',
            kind: 'repair',
            claimId: 'claim-1',
            operationId: 'op-4',
            evidence: 'same work',
            observed: [observedOf(report)],
            remove: [],
            add: [],
            children: [
              {
                title: 'Assemble report again',
                description: 'Write the report',
                inputs: 'same inputs',
                deliverable: 'Assemble report',
                verification: 'report exists',
              },
            ],
            childLinks: [{ childIndex: 0, parentCardId: 'report' }],
          },
        },
      },
    });
    expect(copied.status).toBe(400);
    expect(copied.body).toEqual({ error: 'Repair child repeats an existing assignment' });
    const missing = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        callerSessionId: 'triage-1',
        command: {
          type: 'decomposeTriageCard',
          input: {
            cardId: 'report',
            kind: 'repair',
            claimId: 'claim-1',
            operationId: 'op-5',
            observed: [observedOf(report)],
            remove: [],
            add: [],
            children: [],
          },
        },
      },
    });
    expect(missing.status).toBe(400);
    expect(missing.body).toEqual({ error: 'Repair evidence is required' });
  });
});

describe('triage repair commit and replay', () => {
  test('stale observed graph leaves storage and a concurrent edit intact', async () => {
    const { app, memory } = appOf();
    const report = {
      ...seedCard('report', 'triage', 'Assemble report', undefined, 'proj', ['p1'], 'triage-1'),
      triageClaimId: 'claim-1',
      blockReason: 'missing input',
      blockRetryCount: 1,
    };
    const producer = seedCard('p1', 'todo', 'p1', undefined, 'proj');
    memory.files.set(
      'unused/board-document.json',
      JSON.stringify(serializeBoardCatalog(catalogOf(boardOf(report, producer)))),
    );
    const writesBefore = [...memory.files.keys()].length;
    const stale = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        callerSessionId: 'triage-1',
        command: {
          type: 'decomposeTriageCard',
          input: {
            cardId: 'report',
            kind: 'repair',
            claimId: 'claim-1',
            operationId: 'op-stale',
            evidence: 'old snapshot',
            observed: [observedOf(report), { cardId: 'p1', columnId: 'ready', parentIds: [] }],
            remove: [{ childId: 'report', parentId: 'p1' }],
            add: [{ childId: 'p1', parentId: 'report' }],
            children: [],
          },
        },
      },
    });
    expect(stale.status).toBe(400);
    expect(stale.body).toEqual({ error: 'Repair proposal is stale' });
    const stored = JSON.parse(memory.files.get('unused/board-document.json') ?? '{}') as {
      boards: Array<{ board: BoardState }>;
    };
    expect(stored.boards[0]?.board.tasks.find((task) => task.id === 'p1')?.columnId).toBe('todo');
    expect(writesBefore).toBe([...memory.files.keys()].length);
  });

  test('identical replay returns the original receipt without another write', async () => {
    const { app, memory } = appOf();
    const plan = {
      ...seedCard('plan', 'triage', 'Plan', undefined, 'proj', undefined, 'triage-1'),
      triageClaimId: 'claim-1',
      triageSpecified: true as const,
    };
    memory.files.set(
      'unused/board-document.json',
      JSON.stringify(serializeBoardCatalog(catalogOf(boardOf(plan)))),
    );
    const input = {
      cardId: 'plan',
      kind: 'repair',
      claimId: 'claim-1',
      operationId: 'op-replay',
      finalize: true,
      title: 'Plan',
      description: 'Corrected brief',
      evidence: 'brief was incomplete',
      observed: [observedOf(plan)],
      remove: [],
      add: [],
      children: [],
    };
    const first = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        callerSessionId: 'triage-1',
        command: { type: 'decomposeTriageCard', input },
      },
    });
    expect(first.status).toBe(200);
    const firstReceipt = (first.body as { receipt: unknown }).receipt;
    const afterFirst = memory.files.get('unused/board-document.json');
    const replayed = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        callerSessionId: 'triage-1',
        command: { type: 'decomposeTriageCard', input },
      },
    });
    expect(replayed.status).toBe(200);
    expect((replayed.body as { receipt: unknown }).receipt).toEqual(firstReceipt);
    expect(memory.files.get('unused/board-document.json')).toBe(afterFirst);
    const conflict = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        callerSessionId: 'triage-1',
        command: {
          type: 'decomposeTriageCard',
          input: { ...input, description: 'Different brief' },
        },
      },
    });
    expect(conflict.status).toBe(400);
    expect(conflict.body).toEqual({ error: 'Repair operation conflict' });
  });
});

describe('recovery loop through the service', () => {
  test('five-input repair starts only producers then the original consumer', async () => {
    const { app, memory, starts } = appOf();
    const fixture = reversedReport();
    const found = fixture.tasks.find((task) => task.id === 'report');
    if (found === undefined) {
      throw new Error('missing report');
    }
    const report = {
      ...found,
      columnId: 'triage' as const,
      assigneeSessionId: 'triage-1',
      triageClaimId: 'claim-1',
      triageDecomposedChildIds: [...RECOVERY_PRODUCER_IDS],
      blockReason: 'five inputs missing',
      blockRetryCount: 1,
      blockOccurrenceId: 'occ-report',
    };
    const producers = fixture.tasks.filter((task) => task.id !== 'report');
    const board = {
      ...fixture,
      maxConcurrentRunning: 6,
      originSubscriptions: [{ originSessionId: 'origin-1', rootCardId: 'report' }],
      tasks: [{ ...report, originSessionId: 'origin-1' }, ...producers],
    };
    memory.files.set(
      'unused/board-document.json',
      JSON.stringify(serializeBoardCatalog(catalogOf(board))),
    );
    const repaired = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        callerSessionId: 'triage-1',
        command: {
          type: 'decomposeTriageCard',
          input: {
            cardId: 'report',
            kind: 'repair',
            claimId: 'claim-1',
            operationId: 'op-five',
            evidence: 'producers already exist and were waiting on the report',
            observed: [report, ...producers].map((card) => observedOf(card)),
            remove: RECOVERY_PRODUCER_IDS.map((id) => ({ childId: 'report', parentId: id })),
            add: RECOVERY_PRODUCER_IDS.map((id) => ({ childId: id, parentId: 'report' })),
            children: [],
          },
        },
      },
    });
    expect(repaired.status).toBe(200);
    await app.handle({
      method: 'POST',
      path: '/v1/dispatcher/tick',
      headers: auth,
      body: { boardSlug: 'default' },
    });
    await app.flushDispatcherPasses();
    expect(starts.sort()).toEqual(['p1', 'p2', 'p3', 'p4', 'p5']);
    const afterStart = JSON.parse(memory.files.get('unused/board-document.json') ?? '{}') as {
      boards: Array<{ board: BoardState }>;
    };
    expect(afterStart.boards[0]?.board.tasks.map((task) => task.id).sort()).toEqual(
      ['p1', 'p2', 'p3', 'p4', 'p5', 'report'].sort(),
    );
    expect(afterStart.boards[0]?.board.tasks.find((task) => task.id === 'report')?.columnId).toBe(
      'todo',
    );
    for (const id of RECOVERY_PRODUCER_IDS) {
      const completed = await app.handle({
        method: 'POST',
        path: '/v1/apply',
        headers: auth,
        body: {
          boardSlug: 'default',
          command: { type: 'completeCard', input: { id, summary: `${id} done` } },
        },
      });
      expect(completed.status).toBe(200);
    }
    await app.flushDispatcherPasses();
    const afterClose = JSON.parse(memory.files.get('unused/board-document.json') ?? '{}') as {
      boards: Array<{ board: BoardState }>;
    };
    const settled = afterClose.boards[0]?.board;
    expect(settled).toBeDefined();
    if (settled === undefined) {
      throw new Error('missing settled board');
    }
    expect(settled.tasks.find((task) => task.id === 'report')?.columnId).toBe('running');
    expect(listDispatchClaimCandidates(settled, NOW).map((card) => card.id)).toEqual([]);
    expect(starts.filter((title) => title === 'Assemble report')).toHaveLength(1);
    expect(starts.filter((title) => title !== 'Assemble report').sort()).toEqual([
      'p1',
      'p2',
      'p3',
      'p4',
      'p5',
    ]);
  });

  test('unchanged obstacle stays blocked across wakes and reload', async () => {
    const { app, memory, starts, sends } = appOf();
    const report = {
      ...seedCard('report', 'ready', 'Assemble report', undefined, 'project'),
      originSessionId: 'origin-1',
      triageSpecified: true as const,
    };
    memory.files.set(
      'unused/board-document.json',
      JSON.stringify(
        serializeBoardCatalog(
          catalogOf({
            ...boardOf(report),
            maxConcurrentRunning: 2,
            originSubscriptions: [{ originSessionId: 'origin-1', rootCardId: 'report' }],
          }),
        ),
      ),
    );
    const blocked = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'blockCard',
          input: { id: 'report', reason: 'five inputs missing' },
        },
      },
    });
    expect(blocked.status).toBe(200);
    expect(sends).toEqual(['Kanban card report is blocked.\nReason: five inputs missing']);
    const occurrence = (blocked.body as { board: BoardState }).board.tasks[0]?.blockOccurrenceId;
    expect(occurrence).toBeDefined();
    await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: {
          type: 'requestTriage',
          input: { id: 'report', reason: 'recover' },
        },
      },
    });
    await app.handle({
      method: 'POST',
      path: '/v1/dispatcher/tick',
      headers: auth,
      body: { boardSlug: 'default' },
    });
    await app.flushDispatcherPasses();
    expect(starts).toEqual(['Assemble report']);
    const restated = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        callerSessionId: 'sess-1',
        command: {
          type: 'blockCard',
          input: { id: 'report', reason: 'five inputs missing' },
        },
      },
    });
    expect(restated.status).toBe(200);
    const unresolved = (restated.body as { board: BoardState }).board;
    expect(unresolved.tasks[0]?.columnId).toBe('blocked');
    expect(unresolved.tasks[0]?.blockOccurrenceId).toBe(occurrence);
    expect(unresolved.tasks.map((task) => task.id)).toEqual(['report']);
    expect(listDispatchClaimCandidates(unresolved, NOW).map((card) => card.id)).not.toContain(
      'report',
    );
    expect(listTriageClaimCandidates(unresolved).map((card) => card.id)).not.toContain('report');
    expect(sends).toHaveLength(1);
    await app.handle({
      method: 'POST',
      path: '/v1/dispatcher/tick',
      headers: auth,
      body: { boardSlug: 'default' },
    });
    await app.flushDispatcherPasses();
    const reloaded = appOf();
    reloaded.memory.files.set(
      'unused/board-document.json',
      memory.files.get('unused/board-document.json') ?? '',
    );
    await reloaded.app.handle({
      method: 'GET',
      path: '/v1/document',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    await reloaded.app.handle({
      method: 'POST',
      path: '/v1/dispatcher/tick',
      headers: auth,
      body: { boardSlug: 'default' },
    });
    await reloaded.app.flushDispatcherPasses();
    const stored = JSON.parse(reloaded.memory.files.get('unused/board-document.json') ?? '{}') as {
      boards: Array<{ board: BoardState }>;
    };
    expect(stored.boards[0]?.board.tasks[0]?.columnId).toBe('blocked');
    expect(stored.boards[0]?.board.tasks[0]?.blockOccurrenceId).toBe(occurrence);
    expect(starts).toEqual(['Assemble report']);
    expect(reloaded.starts).toEqual([]);
    expect(sends).toHaveLength(1);
    expect(reloaded.sends).toEqual([]);
  });
});
