import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { BoardState, TaskCard } from '../src/domain/index.ts';
import { createServiceApp } from '../src/service/app.ts';
import type { ServiceSessionControl } from '../src/service/hostSessions.ts';
import { createUnavailablePrCompletionChecksPort } from '../src/service/prCompletionChecks.ts';
import { serializeBoardCatalog } from '../src/store/index.ts';
import { boardOf, seedCard } from './support/host.ts';

const auth = { authorization: 'Bearer secret' };
const NOW = '2026-12-15T03:00:00.000Z';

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

function appOf(
  board: BoardState,
  overrides: Partial<{
    sessionControl: ServiceSessionControl;
  }> = {},
) {
  const memory = memoryFiles();
  const emits: Array<{ topic: string }> = [];
  const stops: string[] = [];
  const sessionControl =
    overrides.sessionControl ??
    ({
      lastReply: async () => null,
      send: async () => undefined,
      stop: async (sessionId) => {
        stops.push(sessionId);
      },
    } satisfies ServiceSessionControl);
  const app = createServiceApp({
    dataDir: 'unused',
    token: 'secret',
    port: 0,
    nowIso: () => NOW,
    newId: () => 'id-1',
    prCompletionChecks: createUnavailablePrCompletionChecksPort(),
    sessionControl,
    emit: async (topic) => {
      emits.push({ topic });
    },
    readFile: memory.readFile,
    writeFile: memory.writeFile,
    renameFile: memory.renameFile,
  });
  memory.files.set(
    'unused/board-document.json',
    JSON.stringify(serializeBoardCatalog(catalogOf(board))),
  );
  return { app, memory, emits, stops };
}

function withSession(card: TaskCard, sessionId: string): TaskCard {
  return { ...card, assigneeSessionId: sessionId };
}

describe('delete abort session service', () => {
  test('deleteCard stops the pre-mutate assignee session after persist', async () => {
    const { app, stops } = appOf(
      boardOf(withSession(seedCard('run', 'running', 'Run', undefined, 'proj'), 'ses-1')),
    );
    const deleted = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'deleteCard', input: { id: 'run' } },
      },
    });
    expect(deleted.status).toBe(200);
    expect(stops).toEqual(['ses-1']);
    expect(
      (deleted.body as { board: BoardState }).board.tasks.some((task) => task.id === 'run'),
    ).toBe(false);
  });

  test('deleteCards stops each distinct session once and writes once', async () => {
    let writes = 0;
    const memory = memoryFiles();
    const stops: string[] = [];
    const emits: string[] = [];
    const originalWrite = memory.writeFile;
    memory.writeFile = async (path, content, exclusive) => {
      writes += 1;
      return originalWrite(path, content, exclusive);
    };
    const board = boardOf(
      withSession(seedCard('a', 'running', 'A', undefined, 'proj'), 'ses-1'),
      withSession(seedCard('b', 'running', 'B', undefined, 'proj'), 'ses-2'),
      withSession(seedCard('c', 'todo', 'C', undefined, 'proj'), 'ses-1'),
    );
    memory.files.set(
      'unused/board-document.json',
      JSON.stringify(serializeBoardCatalog(catalogOf(board))),
    );
    const app = createServiceApp({
      dataDir: 'unused',
      token: 'secret',
      port: 0,
      nowIso: () => NOW,
      newId: () => 'id-1',
      prCompletionChecks: createUnavailablePrCompletionChecksPort(),
      sessionControl: {
        lastReply: async () => null,
        send: async () => undefined,
        stop: async (sessionId) => {
          stops.push(sessionId);
        },
      },
      emit: async (topic) => {
        emits.push(topic);
      },
      readFile: memory.readFile,
      writeFile: memory.writeFile,
      renameFile: memory.renameFile,
    });
    writes = 0;
    emits.length = 0;
    const deleted = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'deleteCards', input: { ids: ['a', 'b', 'a', 'c'] } },
      },
    });
    expect(deleted.status).toBe(200);
    expect(writes).toBe(1);
    expect(emits).toEqual(['kanban-flow.board-changed']);
    expect(stops).toEqual(['ses-1', 'ses-2']);
    expect((deleted.body as { board: BoardState }).board.tasks.map((task) => task.id)).toEqual([]);
  });

  test('stop failure still returns 200 for deleteCard', async () => {
    const errors: string[] = [];
    const originalError = console.error;
    console.error = (...args: unknown[]) => {
      errors.push(args.map(String).join(' '));
    };
    try {
      const { app } = appOf(
        boardOf(withSession(seedCard('run', 'running', 'Run', undefined, 'proj'), 'ses-fail')),
        {
          sessionControl: {
            lastReply: async () => null,
            send: async () => undefined,
            stop: async () => {
              throw new Error('host stop boom');
            },
          },
        },
      );
      const deleted = await app.handle({
        method: 'POST',
        path: '/v1/apply',
        headers: auth,
        body: {
          boardSlug: 'default',
          command: { type: 'deleteCard', input: { id: 'run' } },
        },
      });
      expect(deleted.status).toBe(200);
      expect(errors.some((line) => line.includes('sessions.stop failed after delete'))).toBe(true);
      expect(errors.some((line) => line.includes('host stop boom'))).toBe(true);
    } finally {
      console.error = originalError;
    }
  });

  test('deleteCards rejects empty ids and missing id without write', async () => {
    const { app, memory } = appOf(boardOf(seedCard('a', 'todo', 'A')));
    const before = memory.files.get('unused/board-document.json');
    const empty = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'deleteCards', input: { ids: [] } },
      },
    });
    expect(empty.status).toBe(400);
    const guestNow = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'deleteCards', input: { ids: ['a'], nowIso: 'T' } },
      },
    });
    expect(guestNow.status).toBe(400);
    const missing = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'deleteCards', input: { ids: ['a', 'missing'] } },
      },
    });
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ error: 'Card not found: missing' });
    expect(memory.files.get('unused/board-document.json')).toBe(before);
  });

  test('domain helpers stay free of sessions.stop', () => {
    const domainSrc = [
      readFileSync('src/domain/deleteCard.ts', 'utf8'),
      readFileSync('src/domain/events.ts', 'utf8'),
      readFileSync('src/domain/index.ts', 'utf8'),
    ].join('\n');
    expect(domainSrc).not.toContain('sessions.stop');
  });
});
