import { describe, expect, test } from 'bun:test';
import type { BoardState } from '../src/domain/index.ts';
import { createServiceApp } from '../src/service/app.ts';
import { createUnavailablePrCompletionChecksPort } from '../src/service/prCompletionChecks.ts';
import { deserializeBoardCatalog, serializeBoardCatalog } from '../src/store/index.ts';
import { boardOf, seedCard } from './support/host.ts';

const auth = { authorization: 'Bearer secret' };
const NOW = '2026-12-23T12:00:00.000Z';
const DOC = 'unused/board-document.json';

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

function appOf(memory: ReturnType<typeof memoryFiles>, starts: string[]) {
  return createServiceApp({
    dataDir: 'unused',
    token: 'secret',
    port: 0,
    nowIso: () => NOW,
    newId: () => 'id-rollback',
    prCompletionChecks: createUnavailablePrCompletionChecksPort(),
    startServiceSession: async (input) => {
      starts.push(input.title);
      return { sessionId: `sess-${String(starts.length)}`, directory: input.directory ?? null };
    },
    sessionControl: {
      lastReply: async () => null,
      send: async () => undefined,
      stop: async () => undefined,
    },
    emit: async () => undefined,
    readFile: memory.readFile,
    writeFile: memory.writeFile,
    renameFile: memory.renameFile,
  });
}

function catalogOf(board: BoardState) {
  return {
    boards: [
      {
        slug: 'default',
        name: 'default',
        description: '',
        board,
        events: [] as const,
      },
    ],
  };
}

describe('rollback rehearsal on a disposable catalog', () => {
  test('pause, snapshot, reload and compare ownership, receipts, bindings and claims', async () => {
    const memory = memoryFiles();
    const starts: string[] = [];
    const live: BoardState = {
      ...boardOf(
        {
          ...seedCard('root', 'todo', 'Root', undefined, 'project'),
          worktreeRequested: true,
          worktreeDirectory: '/tmp/root-copy',
          worktreeProjectId: 'project',
        },
        seedCard('child', 'todo', 'Child', undefined, 'project', ['root']),
        {
          ...seedCard('plan', 'triage', 'Plan', undefined, 'project', undefined, 'triage-1'),
          triageClaimId: 'claim-1',
        },
      ),
      resourceLocks: [{ resource: 'image', ownerCardId: 'root' }],
      repairReceipts: [
        {
          boardSlug: 'default',
          cardId: 'plan',
          claimId: 'claim-0',
          operationId: 'op-1',
          callerSessionId: 'triage-0',
          createdIds: [],
          observed: [{ cardId: 'plan', columnId: 'triage', parentIds: [] }],
          acceptedInput: '{}',
        },
      ],
    };
    memory.files.set(DOC, JSON.stringify(serializeBoardCatalog(catalogOf(live))));
    const app = appOf(memory, starts);
    const paused = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'setBoardDispatcherSettings', input: { maxConcurrentRunning: null } },
      },
    });
    expect(paused.status).toBe(200);
    const snapshot = memory.files.get(DOC);
    if (snapshot === undefined) {
      throw new Error('missing snapshot');
    }
    await app.handle({
      method: 'POST',
      path: '/v1/dispatcher/tick',
      headers: auth,
      body: { boardSlug: 'default' },
    });
    await app.flushDispatcherPasses();
    expect(starts).toEqual([]);
    const restored = memoryFiles();
    restored.files.set(DOC, snapshot);
    const reloadedStarts: string[] = [];
    const reloaded = appOf(restored, reloadedStarts);
    const document = await reloaded.handle({
      method: 'GET',
      path: '/v1/document',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    expect(document.status).toBe(200);
    const catalog = deserializeBoardCatalog(JSON.parse(snapshot));
    const board = catalog.boards[0]?.board;
    expect(board?.resourceLocks).toEqual([{ resource: 'image', ownerCardId: 'root' }]);
    expect(board?.repairReceipts?.[0]?.operationId).toBe('op-1');
    expect(board?.tasks.find((task) => task.id === 'root')?.worktreeDirectory).toBe(
      '/tmp/root-copy',
    );
    expect(board?.tasks.find((task) => task.id === 'plan')?.triageClaimId).toBe('claim-1');
    expect((document.body as { board: BoardState }).board.resourceLocks).toEqual(
      board?.resourceLocks,
    );
    expect(reloadedStarts).toEqual([]);
  });
});
