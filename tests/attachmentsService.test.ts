import { describe, expect, test } from 'bun:test';
import { createEmptyBoard } from '../src/domain/index.ts';
import { createServiceApp } from '../src/service/app.ts';
import { createUnavailablePrCompletionChecksPort } from '../src/service/prCompletionChecks.ts';
import { serializeBoardCatalog } from '../src/store/index.ts';
import { seedCard } from './support/host.ts';

function memoryFiles() {
  const files = new Map<string, string>();
  const bytes = new Map<string, Uint8Array>();
  return {
    files,
    bytes,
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
    readBytes: async (path: string) => bytes.get(path),
    writeBytes: async (path: string, data: Uint8Array) => {
      bytes.set(path, data);
    },
    unlinkFile: async (path: string) => {
      bytes.delete(path);
    },
    listAttachmentBasenames: async () =>
      [...bytes.keys()].map((path) => path.replace(/\\/g, '/').split('/').pop() ?? ''),
  };
}

function appOf() {
  const memory = memoryFiles();
  const emits: Array<{ topic: string }> = [];
  const app = createServiceApp({
    dataDir: 'fake-service',
    token: 'secret',
    port: 0,
    nowIso: () => 'T',
    newId: () => 'att-1',
    prCompletionChecks: createUnavailablePrCompletionChecksPort(),
    emit: async (topic) => {
      emits.push({ topic });
    },
    readFile: memory.readFile,
    writeFile: memory.writeFile,
    renameFile: memory.renameFile,
    readBytes: memory.readBytes,
    writeBytes: memory.writeBytes,
    unlinkFile: memory.unlinkFile,
    listAttachmentBasenames: memory.listAttachmentBasenames,
  });
  return { app, memory, emits };
}

const auth = { authorization: 'Bearer secret' };

function seedCatalog(maxAttachmentBytes?: number) {
  return serializeBoardCatalog({
    boards: [
      {
        slug: 'default',
        name: 'Default',
        description: '',
        board: {
          ...createEmptyBoard(),
          ...(maxAttachmentBytes === undefined ? {} : { maxAttachmentBytes }),
          tasks: [seedCard('c1', 'todo', 'Card')],
        },
        events: [],
      },
    ],
  });
}

describe('attachments service', () => {
  test('attach requires setting, stores bytes, show lists absolutePath, remove GCs', async () => {
    const { app, memory, emits } = appOf();
    memory.files.set('fake-service/board-document.json', JSON.stringify(seedCatalog()));
    const unset = await app.handle({
      method: 'POST',
      path: '/v1/attachments',
      headers: auth,
      body: {
        boardSlug: 'default',
        cardId: 'c1',
        name: 'a.txt',
        contentBase64: btoa('hi'),
      },
    });
    expect(unset.status).toBe(400);
    expect(unset.body).toEqual({
      error: 'Board setting maxAttachmentBytes is required before attaching files',
    });

    await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'setMaxAttachmentBytes', input: { maxAttachmentBytes: 10 } },
      },
    });

    const attached = await app.handle({
      method: 'POST',
      path: '/v1/attachments',
      headers: auth,
      body: {
        boardSlug: 'default',
        cardId: 'c1',
        name: 'a.txt',
        contentBase64: btoa('hi'),
      },
    });
    expect(attached.status).toBe(200);
    const body = attached.body as {
      attachment: { id: string; absolutePath: string; byteLength: number };
    };
    expect(body.attachment.id).toBe('att-1');
    expect(body.attachment.byteLength).toBe(2);
    expect(body.attachment.absolutePath.replace(/\\/g, '/')).toContain('attachments/att-1');
    expect(emits.some((item) => item.topic === 'kanban-flow.board-changed')).toBe(true);

    const show = await app.handle({
      method: 'GET',
      path: '/v1/cards/c1',
      query: { boardSlug: 'default' },
      headers: auth,
    });
    expect(show.status).toBe(200);
    const showBody = show.body as { attachments: Array<{ absolutePath: string }> };
    expect(showBody.attachments).toHaveLength(1);

    const removed = await app.handle({
      method: 'POST',
      path: '/v1/apply',
      headers: auth,
      body: {
        boardSlug: 'default',
        command: { type: 'removeCardAttachment', input: { id: 'c1', attachmentId: 'att-1' } },
      },
    });
    expect(removed.status).toBe(200);
    expect([...memory.bytes.keys()].some((key) => key.includes('att-1'))).toBe(false);
  });

  test('over limit and invalid base64 leave board unchanged', async () => {
    const { app, memory } = appOf();
    memory.files.set('fake-service/board-document.json', JSON.stringify(seedCatalog(2)));
    const over = await app.handle({
      method: 'POST',
      path: '/v1/attachments',
      headers: auth,
      body: {
        boardSlug: 'default',
        cardId: 'c1',
        name: 'a.txt',
        contentBase64: btoa('hey'),
      },
    });
    expect(over.body).toEqual({ error: 'Attachment exceeds maxAttachmentBytes (2)' });
    expect(memory.bytes.size).toBe(0);

    const bad = await app.handle({
      method: 'POST',
      path: '/v1/attachments',
      headers: auth,
      body: {
        boardSlug: 'default',
        cardId: 'c1',
        name: 'a.txt',
        contentBase64: '%%%',
      },
    });
    expect(bad.body).toEqual({ error: 'Invalid contentBase64' });
  });

  test('Bearer required on attachment routes; blank boardSlug 400', async () => {
    const { app } = appOf();
    const unauth = await app.handle({
      method: 'POST',
      path: '/v1/attachments',
      headers: {},
      body: { boardSlug: 'default', cardId: 'c1', name: 'a', contentBase64: '' },
    });
    expect(unauth.status).toBe(401);
    const blank = await app.handle({
      method: 'GET',
      path: '/v1/attachments/x',
      query: { boardSlug: '', cardId: 'c1' },
      headers: auth,
    });
    expect(blank.status).toBe(400);
    expect(blank.body).toEqual({ error: 'boardSlug is required' });
  });
});
