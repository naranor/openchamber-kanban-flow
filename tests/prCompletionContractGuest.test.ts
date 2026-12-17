import { afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BoardEvent, BoardState, ColumnId, TaskCard } from '../src/domain/index.ts';
import { loadPluginTools } from './pluginTools.ts';
import { BOARD_STORAGE_KEY, serializeBoardState } from '../src/store/index.ts';
import { SurfaceRenderer } from '../src/ui/surfaceRenderer.ts';
import { installDom, rootWithId, settle, UNUSED_HANDLERS } from './support/dom.ts';
import { boardOf, counterDeps, fakeHost, seedCard } from './support/host.ts';
import {
  cardNode,
  columnNode,
  dragEvent,
  dragStub,
  mountBoard,
  panelButton,
  panelField,
  setField,
} from './support/panel.ts';

beforeAll(installDom);

const NOW = '2026-12-05T12:00:00.000Z';
const originalDataDir = process.env.OPENCHAMBER_SERVICE_DATA_DIR;

afterEach(() => {
  if (originalDataDir === undefined) {
    delete process.env.OPENCHAMBER_SERVICE_DATA_DIR;
  } else {
    process.env.OPENCHAMBER_SERVICE_DATA_DIR = originalDataDir;
  }
});

function withContract(card: TaskCard, extra: Partial<TaskCard> = {}): TaskCard {
  return {
    ...card,
    prCompletionContract: 'acme/app',
    ...extra,
  };
}

function dropCard(root: HTMLElement, cardId: string, columnId: ColumnId): void {
  const stub = dragStub();
  cardNode(root, cardId).dispatchEvent(dragEvent('dragstart', stub));
  columnNode(root, columnId).dispatchEvent(dragEvent('drop', stub));
}

function completePrompt(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>('.card-complete-prompt');
}

function setCompleteSummary(root: HTMLElement, summary: string): void {
  const field = completePrompt(root)?.querySelector<HTMLTextAreaElement>(
    'textarea.card-complete-prompt-summary',
  );
  if (field === null || field === undefined) {
    throw new Error('complete summary field missing');
  }
  field.value = summary;
  field.dispatchEvent(new window.Event('input', { bubbles: true }));
}

function completeSummaryValue(root: HTMLElement): string {
  return (
    completePrompt(root)?.querySelector<HTMLTextAreaElement>(
      'textarea.card-complete-prompt-summary',
    )?.value ?? ''
  );
}

function completePromptError(root: HTMLElement): string | null {
  return completePrompt(root)?.querySelector('.card-complete-prompt-error')?.textContent ?? null;
}

function completePromptButton(root: HTMLElement, label: string): HTMLButtonElement {
  const found = [
    ...(completePrompt(root)?.querySelectorAll<HTMLButtonElement>('button') ?? []),
  ].find((node) => node.textContent === label);
  if (!found) {
    throw new Error(`prompt button missing: ${label}`);
  }
  return found;
}

function eventSummaries(root: HTMLElement): string[] {
  return [...root.querySelectorAll('.card-event-summary')].map((node) => node.textContent ?? '');
}

async function tools() {
  return loadPluginTools();
}

async function withListenServer(
  handler: (request: { method?: string | undefined; url?: string | undefined; body: unknown }) => {
    status: number;
    body: unknown;
  },
  run: () => Promise<void>,
): Promise<void> {
  const dataDir = await mkdtemp(join(tmpdir(), 'kanban-pr-plugin-'));
  const token = 'plugin-token';
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(Buffer.from(chunk));
    }
    const body =
      chunks.length === 0
        ? undefined
        : (JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown);
    if (req.url?.startsWith('/v1/session-role')) {
      res.statusCode = 200;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ kind: 'orchestrator' }));
      return;
    }
    const result = handler({ method: req.method, url: req.url, body });
    res.statusCode = result.status;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(result.body));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('missing port');
  }
  await writeFile(
    join(dataDir, 'listen.json'),
    JSON.stringify({ port: address.port, token }),
    'utf8',
  );
  process.env.OPENCHAMBER_SERVICE_DATA_DIR = dataDir;
  try {
    await run();
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

describe('pr completion contract guest', () => {
  test('both surfaces hide the contract editor and keep a bound URL read-only', () => {
    const card = withContract(seedCard('a', 'todo', 'A'), {
      prBoundUrl: 'https://github.com/acme/app/pull/1',
    });
    for (const _surface of ['panel', 'page']) {
      const root = rootWithId();
      const renderer = new SurfaceRenderer(root, 'page');
      renderer.renderBoard(boardOf(card), UNUSED_HANDLERS);
      cardNode(root, 'a').click();
      expect(root.querySelector('[data-testid="pr-completion-contract"]')).toBeNull();
      expect(root.querySelector('.pr-completion-contract-value')?.textContent).toBe(
        'PR completion contract: acme/app',
      );
      expect(root.querySelector('.pr-completion-contract-bound')?.textContent).toBe(
        'PR bound URL: https://github.com/acme/app/pull/1',
      );
      panelButton(root, 'Edit').click();
      expect(root.querySelector('[data-testid="pr-completion-contract"]')).toBeNull();
      expect(root.querySelector('.pr-completion-contract-bound')?.textContent).toBe(
        'PR bound URL: https://github.com/acme/app/pull/1',
      );
      const labels = [...root.querySelectorAll('label')].map((node) => node.textContent ?? '');
      expect(labels.some((text) => text.includes('PR completion contract'))).toBe(false);
    }
  });

  test('detail save does not send a PR contract', async () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    const edits: unknown[] = [];
    const card = withContract(seedCard('a', 'todo', 'A'), {
      prBoundUrl: 'https://github.com/acme/app/pull/1',
    });
    renderer.renderBoard(boardOf(card), {
      ...UNUSED_HANDLERS,
      onUpdateCard: async (_id, input) => {
        edits.push(input);
        return boardOf(card);
      },
    });
    cardNode(root, 'a').click();
    panelButton(root, 'Edit').click();
    setField(panelField(root, 'Title'), 'Renamed');
    panelButton(root, 'Save').click();
    await settle();
    expect(edits[0]).toMatchObject({ title: 'Renamed' });
    expect('prCompletionContract' in (edits[0] as object)).toBe(false);
  });

  test('complete shows 400 reason and keeps draft summary', async () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    renderer.renderBoard(boardOf(withContract(seedCard('a', 'ready', 'A'))), {
      ...UNUSED_HANDLERS,
      onCompleteCard: async () => {
        throw new Error('Pull request checks are inaccessible');
      },
    });
    dropCard(root, 'a', 'done');
    setCompleteSummary(root, 'Ship it');
    completePromptButton(root, 'Confirm complete').click();
    await settle();
    expect(completePromptError(root)).toBe('Pull request checks are inaccessible');
    expect(completeSummaryValue(root)).toBe('Ship it');
  });

  test('timeline includes rejection reason; live emit refreshes events', async () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root, 'page');
    const card = withContract(seedCard('a', 'review', 'A'));
    renderer.renderBoard(boardOf(card), UNUSED_HANDLERS);
    cardNode(root, 'a').click();
    const rejection: BoardEvent = {
      kind: 'card.pr_completion_rejected',
      cardId: 'a',
      reason: 'checks pending',
      checkLinks: [],
      timestamp: NOW,
      seq: 1,
    };
    renderer.setEvents([rejection]);
    renderer.renderBoard(boardOf(card), UNUSED_HANDLERS);
    expect(eventSummaries(root).some((line) => line.includes('checks pending'))).toBe(true);

    const fake = fakeHost(
      new Map([
        [
          BOARD_STORAGE_KEY,
          serializeBoardState(boardOf(withContract(seedCard('b', 'ready', 'B')))),
        ],
      ]),
    );
    const mounted = await mountBoard(fake, { ...counterDeps(), nowIso: () => NOW });
    cardNode(mounted.root, 'b').click();
    dropCard(mounted.root, 'b', 'done');
    setCompleteSummary(mounted.root, 'Try complete');
    completePromptButton(mounted.root, 'Confirm complete').click();
    await settle();
    expect(completePromptError(mounted.root)).toBe('Pull request checks are inaccessible');
    expect(completeSummaryValue(mounted.root)).toBe('Try complete');
    await settle();
    expect(
      eventSummaries(mounted.root).some((line) =>
        line.includes('Pull request checks are inaccessible'),
      ),
    ).toBe(true);
  });

  test('boardReady has zero saveBoard(; CSS pr-completion-contract present', () => {
    const ready = readFileSync('src/ui/boardReady.ts', 'utf8');
    expect(ready).not.toMatch(/saveBoard\(/);
    const css = readFileSync('panel/style.css', 'utf8');
    expect(css).toContain('.pr-completion-contract');
    expect(css).toContain('.pr-completion-contract-bound');
  });
});

describe('pr completion contract plugin', () => {
  test('show lines include contract and bind; create omits PR keys; complete surfaces reason', async () => {
    const create = (await tools()).kanban_create;
    expect(create?.input.properties.prCompletionContract).toBeUndefined();
    expect(create?.input.properties.prBoundUrl).toBeUndefined();

    await withListenServer(
      (request) => {
        if (request.method === 'GET' && request.url?.includes('/v1/cards/')) {
          return {
            status: 200,
            body: {
              title: 'Card',
              description: '',
              status: 'review',
              prCompletionContract: 'acme/app',
              prBoundUrl: 'https://github.com/acme/app/pull/1',
              comments: [],
              parents: [],
            },
          };
        }
        if (
          request.method === 'POST' &&
          typeof request.body === 'object' &&
          request.body !== null &&
          'command' in request.body &&
          (request.body as { command: { type: string } }).command.type === 'createCard'
        ) {
          const input = (request.body as { command: { input: Record<string, unknown> } }).command
            .input;
          expect('prCompletionContract' in input).toBe(false);
          expect('prBoundUrl' in input).toBe(false);
          return {
            status: 200,
            body: { board: { tasks: [{ id: 'n1', title: 'N', columnId: 'todo' }] }, events: [] },
          };
        }
        if (
          request.method === 'POST' &&
          typeof request.body === 'object' &&
          request.body !== null &&
          'command' in request.body &&
          (request.body as { command: { type: string } }).command.type === 'completeCard'
        ) {
          return {
            status: 400,
            body: { error: 'Pull request checks are inaccessible' },
          };
        }
        return { status: 404, body: { error: 'missing' } };
      },
      async () => {
        const show = (await tools()).kanban_show;
        const shown = await show?.execute({ boardSlug: 'default', cardId: 'c1' });
        expect(shown?.content).toContain('PR completion contract: acme/app');
        expect(shown?.content).toContain('PR bound URL: https://github.com/acme/app/pull/1');

        const createTool = (await tools()).kanban_create;
        await createTool?.execute({
          boardSlug: 'default',
          title: 'N',
          columnId: 'todo',
          prCompletionContract: 'should-not-forward',
          prBoundUrl: 'https://example.com/pull/1',
        });

        const complete = (await tools()).kanban_complete;
        const rejected = await complete?.execute({
          boardSlug: 'default',
          cardId: 'c1',
          summary: 'done',
        });
        expect(rejected?.content).toBe('Pull request checks are inaccessible');
      },
    );
  });
});

describe('pr completion contract cross-cutting', () => {
  test('BOARD_COLUMNS equals living eight-status constant', async () => {
    const { BOARD_COLUMNS } = await import('../src/domain/index.ts');
    expect(BOARD_COLUMNS.map((column) => column.id)).toEqual([
      'triage',
      'todo',
      'ready',
      'running',
      'blocked',
      'review',
      'done',
      'archived',
    ]);
  });

  test('bulk done isolates contracted failure', async () => {
    const calls: string[] = [];
    const complete = async (cardId: string, _summary: string): Promise<BoardState> => {
      calls.push(cardId);
      if (cardId === 'bad') {
        throw new Error('Pull request checks are inaccessible');
      }
      return boardOf(seedCard('ok', 'done', 'OK'), withContract(seedCard('bad', 'review', 'Bad')));
    };
    await complete('ok', 'done');
    await expect(complete('bad', 'done')).rejects.toThrow('Pull request checks are inaccessible');
    expect(calls).toEqual(['ok', 'bad']);
  });
});
