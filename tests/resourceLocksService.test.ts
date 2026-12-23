import { describe, expect, test } from 'bun:test';
import { SESSION_EVENTS_PATH } from '@openchamber/sdk';
import type { BoardState } from '../src/domain/index.ts';
import { createServiceApp } from '../src/service/app.ts';
import type { ServiceSessionControl, StartServiceSession } from '../src/service/hostSessions.ts';
import { createUnavailablePrCompletionChecksPort } from '../src/service/prCompletionChecks.ts';
import { deserializeBoardCatalog, serializeBoardCatalog } from '../src/store/index.ts';
import { boardOf, seedCard } from './support/host.ts';
import { eventOf, finishedContent } from './support/sessionEvents.ts';

const auth = { authorization: 'Bearer secret' };
const NOW = '2026-12-23T10:00:00.000Z';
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

function appOf() {
  const memory = memoryFiles();
  const stopped: string[] = [];
  const startServiceSession: StartServiceSession = async () => ({
    sessionId: 'sess-new',
    directory: null,
  });
  const sessionControl = {
    lastReply: async () => null,
    send: async () => undefined,
    stop: async (sessionId: string) => {
      stopped.push(sessionId);
    },
  } satisfies ServiceSessionControl;
  const app = createServiceApp({
    dataDir: 'unused',
    token: 'secret',
    port: 0,
    nowIso: () => NOW,
    newId: () => 'id-1',
    prCompletionChecks: createUnavailablePrCompletionChecksPort(),
    sessionControl,
    startServiceSession,
    emit: async () => undefined,
    readFile: memory.readFile,
    writeFile: memory.writeFile,
    renameFile: memory.renameFile,
  });
  return { app, memory, stopped };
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

function running(id: string, sessionId: string, parentIds?: readonly string[]) {
  return {
    ...seedCard(id, 'running', id, undefined, 'proj', parentIds, sessionId),
    runAttempts: [{ startedAtIso: NOW, sessionId }],
  };
}

describe('resource lock service', () => {
  test('concurrent contenders grant one tree and park the other', async () => {
    const { app, memory, stopped } = appOf();
    const board = boardOf(
      seedCard('a', 'todo'),
      running('a1', 'sa', ['a']),
      seedCard('b', 'todo'),
      running('b1', 'sb', ['b']),
    );
    memory.files.set(DOC, JSON.stringify(serializeBoardCatalog(catalogOf(board))));
    const [first, second] = await Promise.all([
      app.handle({
        method: 'POST',
        path: '/v1/locks/acquire',
        headers: auth,
        body: {
          boardSlug: 'default',
          callerSessionId: 'sa',
          resource: 'image',
          parentCardId: 'a',
        },
      }),
      app.handle({
        method: 'POST',
        path: '/v1/locks/acquire',
        headers: auth,
        body: {
          boardSlug: 'default',
          callerSessionId: 'sb',
          resource: 'image',
          parentCardId: 'b',
        },
      }),
    ]);
    const statuses = [first, second].map((item) => (item.body as { status?: string }).status);
    expect(statuses.sort()).toEqual(['granted', 'waiting']);
    const stored = deserializeBoardCatalog(JSON.parse(memory.files.get(DOC) ?? '{}'));
    const entry = stored.boards[0];
    if (entry === undefined) {
      throw new Error('missing board');
    }
    expect(entry.board.resourceLocks).toHaveLength(1);
    const waiter = entry.board.tasks.find((card) => card.resourceWait !== undefined);
    expect(waiter?.columnId).toBe('todo');
    expect(waiter?.assigneeSessionId).toBeUndefined();
    expect(stopped).toHaveLength(1);
    const replaySession = waiter?.id === 'a1' ? 'sa' : 'sb';
    const replay = await app.handle({
      method: 'POST',
      path: '/v1/locks/acquire',
      headers: auth,
      body: {
        boardSlug: 'default',
        callerSessionId: replaySession,
        resource: 'image',
        parentCardId: waiter?.id === 'a1' ? 'a' : 'b',
      },
    });
    expect(replay.body).toEqual({
      status: 'waiting',
      ownerCardId: (waiter?.resourceWait ?? { ownerCardId: '' }).ownerCardId,
    });
    const after = deserializeBoardCatalog(JSON.parse(memory.files.get(DOC) ?? '{}'));
    const again = after.boards[0]?.board.tasks.find((card) => card.id === waiter?.id);
    expect(again?.runAttempts?.filter((attempt) => attempt.endedAtIso !== undefined)).toHaveLength(
      waiter?.runAttempts?.filter((attempt) => attempt.endedAtIso !== undefined).length ?? 0,
    );
  });

  test('independent keys, same-tree reuse, bad ancestors and triage callers', async () => {
    const { app, memory } = appOf();
    const board = boardOf(
      seedCard('a', 'todo'),
      running('a1', 'sa', ['a']),
      running('a2', 'sa2', ['a']),
      seedCard('b', 'todo'),
      running('b1', 'sb', ['b']),
      {
        ...seedCard('tri', 'triage', 'tri', undefined, 'proj', undefined, 'st'),
        triageClaimId: 'claim-1',
      },
    );
    memory.files.set(DOC, JSON.stringify(serializeBoardCatalog(catalogOf(board))));
    const grant = await app.handle({
      method: 'POST',
      path: '/v1/locks/acquire',
      headers: auth,
      body: {
        boardSlug: 'default',
        callerSessionId: 'sa',
        resource: 'image',
        parentCardId: 'a',
      },
    });
    expect(grant.body).toEqual({ status: 'granted', ownerCardId: 'a' });
    const reuse = await app.handle({
      method: 'POST',
      path: '/v1/locks/acquire',
      headers: auth,
      body: {
        boardSlug: 'default',
        callerSessionId: 'sa2',
        resource: 'image',
        parentCardId: 'a',
      },
    });
    expect(reuse.body).toEqual({ status: 'granted', ownerCardId: 'a' });
    const other = await app.handle({
      method: 'POST',
      path: '/v1/locks/acquire',
      headers: auth,
      body: {
        boardSlug: 'default',
        callerSessionId: 'sb',
        resource: 'disk',
        parentCardId: 'b',
      },
    });
    expect(other.body).toEqual({ status: 'granted', ownerCardId: 'b' });
    const unrelated = await app.handle({
      method: 'POST',
      path: '/v1/locks/acquire',
      headers: auth,
      body: {
        boardSlug: 'default',
        callerSessionId: 'sb',
        resource: 'net',
        parentCardId: 'a',
      },
    });
    expect(unrelated.status).toBe(400);
    const triage = await app.handle({
      method: 'POST',
      path: '/v1/locks/acquire',
      headers: auth,
      body: {
        boardSlug: 'default',
        callerSessionId: 'st',
        resource: 'net',
        parentCardId: 'tri',
      },
    });
    expect(triage.status).toBe(400);
    expect(triage.body).toEqual({ error: 'Lock acquisition requires an active worker' });
  });

  test('a late session event cannot clear a resource wait', async () => {
    const { app, memory } = appOf();
    const board = boardOf(
      seedCard('a', 'todo'),
      running('a1', 'sa', ['a']),
      seedCard('b', 'todo'),
      running('b1', 'sb', ['b']),
    );
    memory.files.set(DOC, JSON.stringify(serializeBoardCatalog(catalogOf(board))));
    await app.handle({
      method: 'POST',
      path: '/v1/locks/acquire',
      headers: auth,
      body: {
        boardSlug: 'default',
        callerSessionId: 'sa',
        resource: 'image',
        parentCardId: 'a',
      },
    });
    await app.handle({
      method: 'POST',
      path: '/v1/locks/acquire',
      headers: auth,
      body: {
        boardSlug: 'default',
        callerSessionId: 'sb',
        resource: 'image',
        parentCardId: 'b',
      },
    });
    await app.handle({
      method: 'POST',
      path: SESSION_EVENTS_PATH,
      headers: auth,
      body: eventOf('turn-finished', 'sb', { content: finishedContent('late') }),
    });
    const stored = deserializeBoardCatalog(JSON.parse(memory.files.get(DOC) ?? '{}'));
    const waiter = stored.boards[0]?.board.tasks.find((card) => card.id === 'b1');
    expect(waiter?.columnId).toBe('todo');
    expect(waiter?.resourceWait).toEqual({ resource: 'image', ownerCardId: 'a' });
  });
});
