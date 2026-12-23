import { describe, expect, test } from 'bun:test';
import { noteDispatchFailure } from '../src/service/dispatcher.ts';
import { attachmentAbsolutePath } from '../src/service/attachmentFs.ts';
import { planOriginCatalog } from '../src/service/originDelivery.ts';
import { createServiceApp } from '../src/service/app.ts';
import { createUnavailablePrCompletionChecksPort } from '../src/service/prCompletionChecks.ts';
import type { BoardCatalog, BoardEvent } from '../src/domain/index.ts';
import { stampEventSeqs } from '../src/domain/index.ts';
import { GUEST_ATTACH_TEXT_MAX } from '@openchamber/sdk';
import { NOW_ISO, boardOf, seedCard } from './support/host.ts';

const DATA_DIR = 'data-dir';

function catalogOf(
  board: BoardCatalog['boards'][number]['board'],
  events: readonly BoardEvent[],
): BoardCatalog {
  return {
    boards: [
      {
        slug: 'default',
        name: 'Default',
        description: '',
        board,
        events,
      },
    ],
  };
}

function subscribedRoot(id = 'root') {
  return {
    ...boardOf({
      ...seedCard(id, 'done'),
      originSessionId: 'origin-1',
      completionSummary: 'shipped',
      attachments: [
        {
          id: 'a1',
          name: 'note.txt',
          relativePath: 'attachments/a1',
          byteLength: 1,
        },
      ],
    }),
    originSubscriptions: [{ originSessionId: 'origin-1', rootCardId: id }],
  };
}

describe('origin delivery planner', () => {
  test('root done sends one turn with summary and attachment path', () => {
    const events = stampEventSeqs(0, [
      { kind: 'card.completed', cardId: 'root', summary: 'shipped', timestamp: NOW_ISO },
      {
        kind: 'card.moved',
        cardId: 'root',
        fromColumnId: 'todo',
        toColumnId: 'done',
        timestamp: NOW_ISO,
      },
    ]);
    const first = planOriginCatalog(catalogOf(subscribedRoot(), events), DATA_DIR);
    expect(first.turns).toHaveLength(1);
    const turn = first.turns[0];
    expect(turn?.sessionId).toBe('origin-1');
    expect(turn?.prompt).toContain('Kanban root root is done.');
    expect(turn?.prompt).toContain('Completion summary: shipped');
    expect(turn?.prompt).toContain(attachmentAbsolutePath(DATA_DIR, 'attachments/a1'));
    const second = planOriginCatalog(first.catalog, DATA_DIR);
    expect(second.turns).toHaveLength(0);
  });

  test('blocked card in the tree sends one turn with the reason', () => {
    const child = {
      ...seedCard('child', 'blocked'),
      parentIds: ['root'],
      originSessionId: 'origin-1',
      blockType: 'needs_input' as const,
      blockReason: 'need a decision',
    };
    const board = {
      ...subscribedRoot('root'),
      tasks: [
        ...subscribedRoot('root').tasks.map((task) => ({ ...task, columnId: 'todo' as const })),
        child,
      ],
    };
    const events = stampEventSeqs(0, [
      {
        kind: 'card.blocked',
        cardId: 'child',
        reason: 'need a decision',
        blockType: 'needs_input',
        destination: 'blocked',
        timestamp: NOW_ISO,
      },
    ]);
    const planned = planOriginCatalog(catalogOf(board, events), DATA_DIR);
    expect(planned.turns).toEqual([
      {
        sessionId: 'origin-1',
        prompt: 'Kanban card child is blocked.\nReason: need a decision',
      },
    ]);
    expect(planOriginCatalog(planned.catalog, DATA_DIR).turns).toHaveLength(0);
  });

  test('awaiting question sends the stored question text', () => {
    const child = {
      ...seedCard('child', 'blocked'),
      parentIds: ['root'],
      originSessionId: 'origin-1',
      blockType: 'needs_input' as const,
      awaitingInput: 'question' as const,
      assigneeSessionId: 'ses-1',
    };
    const board = {
      ...subscribedRoot('root'),
      tasks: [
        ...subscribedRoot('root').tasks.map((task) => ({ ...task, columnId: 'todo' as const })),
        child,
      ],
    };
    const events = stampEventSeqs(0, [
      {
        kind: 'card.awaiting_input',
        cardId: 'child',
        awaitingInput: 'question',
        timestamp: NOW_ISO,
        questionText: 'Need a port map',
      },
    ]);
    const planned = planOriginCatalog(catalogOf(board, events), DATA_DIR);
    expect(planned.turns).toEqual([
      {
        sessionId: 'origin-1',
        prompt:
          'Kanban card child is blocked.\nReason: awaiting input (question)\nQuestion: Need a port map',
      },
    ]);
  });

  test('awaiting question without text keeps the two-line prompt', () => {
    const child = {
      ...seedCard('child', 'blocked'),
      parentIds: ['root'],
      originSessionId: 'origin-1',
      blockType: 'needs_input' as const,
      awaitingInput: 'question' as const,
      assigneeSessionId: 'ses-1',
    };
    const board = {
      ...subscribedRoot('root'),
      tasks: [
        ...subscribedRoot('root').tasks.map((task) => ({ ...task, columnId: 'todo' as const })),
        child,
      ],
    };
    const events = stampEventSeqs(0, [
      {
        kind: 'card.awaiting_input',
        cardId: 'child',
        awaitingInput: 'question',
        timestamp: NOW_ISO,
      },
    ]);
    const planned = planOriginCatalog(catalogOf(board, events), DATA_DIR);
    expect(planned.turns).toEqual([
      {
        sessionId: 'origin-1',
        prompt: 'Kanban card child is blocked.\nReason: awaiting input (question)',
      },
    ]);
  });

  test('triage restatement of the same occurrence does not send again', () => {
    const child = {
      ...seedCard('child', 'blocked'),
      parentIds: ['root'],
      originSessionId: 'origin-1',
      blockType: 'needs_input' as const,
      blockReason: 'need a decision',
      blockOccurrenceId: 'occ-1',
    };
    const board = {
      ...subscribedRoot('root'),
      tasks: [
        ...subscribedRoot('root').tasks.map((task) => ({ ...task, columnId: 'todo' as const })),
        child,
      ],
    };
    const firstEvents = stampEventSeqs(0, [
      {
        kind: 'card.blocked',
        cardId: 'child',
        reason: 'need a decision',
        blockType: 'needs_input',
        destination: 'blocked',
        timestamp: NOW_ISO,
        blockOccurrenceId: 'occ-1',
      },
    ]);
    const first = planOriginCatalog(catalogOf(board, firstEvents), DATA_DIR);
    expect(first.turns).toHaveLength(1);
    const claimedBoard = first.catalog.boards[0]?.board;
    expect(claimedBoard).toBeDefined();
    if (claimedBoard === undefined) {
      throw new Error('missing claimed board');
    }
    const restatedEvents = stampEventSeqs(1, [
      {
        kind: 'card.blocked',
        cardId: 'child',
        reason: 'need a decision',
        blockType: 'needs_input',
        destination: 'blocked',
        timestamp: NOW_ISO,
        blockOccurrenceId: 'occ-1',
      },
    ]);
    const restated = planOriginCatalog(
      catalogOf(claimedBoard, [...firstEvents, ...restatedEvents]),
      DATA_DIR,
    );
    expect(restated.turns).toHaveLength(0);
    expect(restated.catalog.boards[0]?.board.originDeliveredSeqs).toEqual([1, 2]);
    expect(planOriginCatalog(restated.catalog, DATA_DIR).turns).toHaveLength(0);
  });

  test('a new occurrence with the same reason is delivered once', () => {
    const child = {
      ...seedCard('child', 'blocked'),
      parentIds: ['root'],
      originSessionId: 'origin-1',
      blockType: 'needs_input' as const,
      blockReason: 'need a decision',
      blockOccurrenceId: 'occ-2',
    };
    const board = {
      ...subscribedRoot('root'),
      tasks: [
        ...subscribedRoot('root').tasks.map((task) => ({ ...task, columnId: 'todo' as const })),
        child,
      ],
      originDeliveredSeqs: [1],
    };
    const events = stampEventSeqs(0, [
      {
        kind: 'card.blocked',
        cardId: 'child',
        reason: 'need a decision',
        blockType: 'needs_input',
        destination: 'blocked',
        timestamp: NOW_ISO,
        blockOccurrenceId: 'occ-1',
      },
      {
        kind: 'card.blocked',
        cardId: 'child',
        reason: 'need a decision',
        blockType: 'needs_input',
        destination: 'blocked',
        timestamp: NOW_ISO,
        blockOccurrenceId: 'occ-2',
      },
    ]);
    const planned = planOriginCatalog(catalogOf(board, events), DATA_DIR);
    expect(planned.turns).toEqual([
      {
        sessionId: 'origin-1',
        prompt: 'Kanban card child is blocked.\nReason: need a decision',
      },
    ]);
  });

  test('exhausted park is one blocked turn', () => {
    const card = {
      ...seedCard('root', 'ready', 'Root', undefined, 'proj'),
      originSessionId: 'origin-1',
    };
    const board = {
      ...boardOf(card),
      dispatchFailureLimit: 1,
      originSubscriptions: [{ originSessionId: 'origin-1', rootCardId: 'root' }],
    };
    const failed = noteDispatchFailure(board, [], 'root', 'start failed', NOW_ISO);
    const planned = planOriginCatalog(catalogOf(failed.board, failed.events), DATA_DIR);
    expect(planned.turns).toHaveLength(1);
    expect(planned.turns[0]?.prompt).toContain('Reason: start failed');
    expect(planOriginCatalog(planned.catalog, DATA_DIR).turns).toHaveLength(0);
  });

  test('oversized blocked prompt is not sent or claimed', () => {
    const child = {
      ...seedCard('child', 'blocked'),
      parentIds: ['root'],
      originSessionId: 'origin-1',
      blockType: 'needs_input' as const,
      blockReason: 'x'.repeat(GUEST_ATTACH_TEXT_MAX),
      blockOccurrenceId: 'occ-1',
    };
    const board = {
      ...subscribedRoot('root'),
      tasks: [
        ...subscribedRoot('root').tasks.map((task) => ({ ...task, columnId: 'todo' as const })),
        child,
      ],
    };
    const events = stampEventSeqs(0, [
      {
        kind: 'card.blocked',
        cardId: 'child',
        reason: 'x'.repeat(GUEST_ATTACH_TEXT_MAX),
        blockType: 'needs_input',
        destination: 'blocked',
        timestamp: NOW_ISO,
        blockOccurrenceId: 'occ-1',
      },
    ]);
    const planned = planOriginCatalog(catalogOf(board, events), DATA_DIR);
    expect(planned.turns).toHaveLength(0);
    expect(planned.catalog.boards[0]?.board.originDeliveredSeqs).toBeUndefined();
  });

  test('escaping attachment path does not claim the done seq', () => {
    const board = {
      ...subscribedRoot(),
      tasks: subscribedRoot().tasks.map((task) => ({
        ...task,
        attachments: [
          {
            id: 'a1',
            name: 'note.txt',
            relativePath: '../outside',
            byteLength: 1,
          },
        ],
      })),
    };
    const events = stampEventSeqs(0, [
      { kind: 'card.completed', cardId: 'root', summary: 'shipped', timestamp: NOW_ISO },
    ]);
    const planned = planOriginCatalog(catalogOf(board, events), DATA_DIR);
    expect(planned.turns).toHaveLength(0);
    expect(planned.catalog.boards[0]?.board.originDeliveredSeqs).toBeUndefined();
  });
});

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

describe('origin delivery service', () => {
  test('one turn on root done and none after reload', async () => {
    const memory = memoryFiles();
    const sends: Array<{ sessionId: string; prompt: string }> = [];
    let nextId = 0;
    const bytes = new Map<string, Uint8Array>();
    const app = createServiceApp({
      dataDir: DATA_DIR,
      token: 'secret',
      port: 0,
      nowIso: () => NOW_ISO,
      newId: () => {
        nextId += 1;
        return `id-${String(nextId)}`;
      },
      prCompletionChecks: createUnavailablePrCompletionChecksPort(),
      emit: async () => {},
      readFile: memory.readFile,
      writeFile: memory.writeFile,
      renameFile: memory.renameFile,
      writeBytes: async (path, data) => {
        bytes.set(path, data);
      },
      sessionControl: {
        lastReply: async () => null,
        send: async (sessionId, prompt) => {
          sends.push({ sessionId, prompt });
        },
        stop: async () => {},
      },
    });
    const auth = { authorization: 'Bearer secret' };
    await app.handle({ method: 'POST', path: '/v1/migrate', headers: auth, body: {} });
    await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        callerSessionId: 'origin-1',
        command: {
          type: 'setMaxAttachmentBytes',
          input: { maxAttachmentBytes: 10 },
        },
      },
    });
    const created = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        callerSessionId: 'origin-1',
        command: {
          type: 'createCard',
          input: { title: 'Ask', columnId: 'todo' },
        },
      },
    });
    expect(created.status).toBe(200);
    const cardId = (created.body as { cardId: string }).cardId;
    await app.handle({
      method: 'POST',
      path: '/v1/attachments',
      headers: auth,
      body: {
        boardSlug: 'default',
        cardId,
        name: 'note.txt',
        contentBase64: 'YQ==',
        callerSessionId: 'origin-1',
      },
    });
    const done = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        callerSessionId: 'origin-1',
        command: { type: 'completeCard', input: { id: cardId, summary: 'shipped' } },
      },
    });
    expect(done.status).toBe(200);
    expect(sends).toHaveLength(1);
    expect(sends[0]?.prompt).toContain(`Kanban root ${cardId} is done.`);
    expect(sends[0]?.prompt).toContain('Completion summary: shipped');
    expect(sends[0]?.prompt).toContain(attachmentAbsolutePath(DATA_DIR, 'attachments/id-2'));

    const again = createServiceApp({
      dataDir: DATA_DIR,
      token: 'secret',
      port: 0,
      nowIso: () => NOW_ISO,
      newId: () => 'later',
      prCompletionChecks: createUnavailablePrCompletionChecksPort(),
      emit: async () => {},
      readFile: memory.readFile,
      writeFile: memory.writeFile,
      renameFile: memory.renameFile,
      sessionControl: {
        lastReply: async () => null,
        send: async (sessionId, prompt) => {
          sends.push({ sessionId, prompt });
        },
        stop: async () => {},
      },
    });
    const loaded = await again.handle({
      method: 'GET',
      path: '/v1/document',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    expect(loaded.status).toBe(200);
    expect(sends).toHaveLength(1);
  });

  test('one turn on blocked and none after reload', async () => {
    const memory = memoryFiles();
    const sends: string[] = [];
    let nextId = 0;
    const options = {
      dataDir: DATA_DIR,
      token: 'secret',
      port: 0,
      nowIso: () => NOW_ISO,
      newId: () => {
        nextId += 1;
        return `b-${String(nextId)}`;
      },
      prCompletionChecks: createUnavailablePrCompletionChecksPort(),
      emit: async () => {},
      readFile: memory.readFile,
      writeFile: memory.writeFile,
      renameFile: memory.renameFile,
      sessionControl: {
        lastReply: async () => null,
        send: async (_sessionId: string, prompt: string) => {
          sends.push(prompt);
        },
        stop: async () => {},
      },
    };
    const app = createServiceApp(options);
    const auth = { authorization: 'Bearer secret' };
    await app.handle({ method: 'POST', path: '/v1/migrate', headers: auth, body: {} });
    const created = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        callerSessionId: 'origin-1',
        command: { type: 'createCard', input: { title: 'Ask', columnId: 'todo' } },
      },
    });
    const cardId = (created.body as { cardId: string }).cardId;
    const blocked = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        callerSessionId: 'origin-1',
        command: {
          type: 'blockCard',
          input: { id: cardId, reason: 'need a decision', blockType: 'needs_input' },
        },
      },
    });
    expect(blocked.status).toBe(200);
    expect(sends).toEqual([`Kanban card ${cardId} is blocked.\nReason: need a decision`]);
    const reloaded = createServiceApp({
      ...options,
      newId: () => 'unused',
      sessionControl: {
        lastReply: async () => null,
        send: async (_sessionId: string, prompt: string) => {
          sends.push(prompt);
        },
        stop: async () => {},
      },
    });
    await reloaded.handle({
      method: 'GET',
      path: '/v1/document',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    expect(sends).toHaveLength(1);
  });

  test('send failure keeps the claim and a comment does not notify', async () => {
    const memory = memoryFiles();
    const sends: string[] = [];
    let failSend = true;
    let nextId = 0;
    const options = {
      dataDir: DATA_DIR,
      token: 'secret',
      port: 0,
      nowIso: () => NOW_ISO,
      newId: () => {
        nextId += 1;
        return `c-${String(nextId)}`;
      },
      prCompletionChecks: createUnavailablePrCompletionChecksPort(),
      emit: async () => {},
      readFile: memory.readFile,
      writeFile: memory.writeFile,
      renameFile: memory.renameFile,
      sessionControl: {
        lastReply: async () => null,
        send: async (_sessionId: string, prompt: string) => {
          if (failSend) {
            throw new Error('send failed');
          }
          sends.push(prompt);
        },
        stop: async () => {},
      },
    };
    const app = createServiceApp(options);
    const auth = { authorization: 'Bearer secret' };
    await app.handle({ method: 'POST', path: '/v1/migrate', headers: auth, body: {} });
    await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'setUserLabel', input: { label: 'Igor' } },
      },
    });
    const created = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        callerSessionId: 'origin-1',
        command: { type: 'createCard', input: { title: 'Ask', columnId: 'todo' } },
      },
    });
    const cardId = (created.body as { cardId: string }).cardId;
    const blocked = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        callerSessionId: 'origin-1',
        command: {
          type: 'blockCard',
          input: { id: cardId, reason: 'need a decision', blockType: 'needs_input' },
        },
      },
    });
    expect(blocked.status).toBe(200);
    expect(sends).toEqual([]);
    failSend = false;
    const commented = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'addComment', input: { id: cardId, text: 'still waiting' } },
      },
    });
    expect(commented.status).toBe(200);
    expect(sends).toEqual([]);
    const reloaded = createServiceApp({
      ...options,
      newId: () => 'unused',
    });
    await reloaded.handle({
      method: 'GET',
      path: '/v1/document',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    expect(sends).toEqual([]);
  });
});
