import { asEventDrafts, stampEventSeqs } from '../src/domain/index.ts';
import { describe, expect, test } from 'bun:test';
import type { JsonValue } from '@openchamber/sdk';
import {
  BOARD_STORAGE_KEY,
  EVENT_LOG_STORAGE_KEY,
  serializeBoardState,
  serializeEventLog,
} from '../src/store/index.ts';
import { createBoardReady } from '../src/ui/boardReady.ts';
import { settle } from './support/dom.ts';
import {
  boardOf,
  boardWithLabel,
  eventsOf,
  fakeHost,
  rendererSpy,
  seedCard,
  seedEvents,
} from './support/host.ts';

const CMD_ISO = '2026-12-04T09:00:00.000Z';

describe('boardReady service hydration and command integration', () => {
  test('migrates storage on document 404 then loads from service with events', async () => {
    const seeded = stampEventSeqs(0, [
      {
        kind: 'card.created' as const,
        cardId: 'a',
        columnId: 'todo' as const,
        timestamp: CMD_ISO,
      },
    ]);
    const store = new Map<string, JsonValue>([
      [BOARD_STORAGE_KEY, serializeBoardState(boardOf(seedCard('a', 'todo')))],
    ]);
    seedEvents(store, seeded);
    const fake = fakeHost(store, [], { nowIso: () => CMD_ISO });
    const spy = rendererSpy();
    await createBoardReady(spy.renderer, { surface: 'panel' })(fake.host);
    expect(spy.renders[0]?.tasks.map((task) => task.id)).toEqual(['a']);
    expect(spy.eventLogs.at(-1)).toEqual(seeded);
    expect(
      fake.getKeys.filter((key) => key === BOARD_STORAGE_KEY || key === EVENT_LOG_STORAGE_KEY),
    ).toEqual([BOARD_STORAGE_KEY, EVENT_LOG_STORAGE_KEY]);
    expect(fake.setCalls).toBe(0);
  });

  test('migrate courier sends events [] when events key is missing', async () => {
    const store = new Map<string, JsonValue>([
      [BOARD_STORAGE_KEY, serializeBoardState(boardOf(seedCard('a', 'todo')))],
    ]);
    const fake = fakeHost(store, [], { nowIso: () => CMD_ISO });
    const spy = rendererSpy();
    await createBoardReady(spy.renderer, { surface: 'panel' })(fake.host);
    const migrate = fake.serviceRequests.find(
      (request) => request.method === 'POST' && request.path === '/v1/migrate',
    );
    expect(migrate?.body).toBeDefined();
    const migrateBody = migrate?.body;
    if (migrateBody === undefined) {
      throw new Error('missing migrate body');
    }
    const body = JSON.parse(migrateBody) as { board: unknown; events: [] };
    expect(asEventDrafts(body.events)).toEqual([]);
    expect(spy.renders[0]?.tasks).toHaveLength(1);
    expect(asEventDrafts(eventsOf(fake))).toEqual([]);
  });

  test('non-404 document errors render Retry without migrate', async () => {
    const fake = fakeHost();
    fake.nextServiceRequest(async () => ({
      status: 500,
      body: JSON.stringify({ error: 'Service down' }),
    }));
    const spy = rendererSpy();
    await createBoardReady(spy.renderer, { surface: 'panel' })(fake.host);
    expect(spy.errors).toEqual(['Service down']);
    expect(spy.retries).toHaveLength(1);
    expect(fake.serviceRequests.some((request) => request.path === '/v1/migrate')).toBe(false);
  });

  test('onSetUserLabel and commands omit guest nowIso and skip storage SoT writes', async () => {
    const fake = fakeHost(
      new Map([
        [BOARD_STORAGE_KEY, serializeBoardState(boardWithLabel('Ann', seedCard('a', 'todo')))],
      ]),
      [],
      { nowIso: () => CMD_ISO },
    );
    const spy = rendererSpy();
    await createBoardReady(spy.renderer, { surface: 'panel' })(fake.host);
    await spy.handlers().onSetUserLabel('Bob');
    expect(fake.setCalls).toBe(0);
    expect(asEventDrafts(eventsOf(fake))).toEqual([
      { kind: 'board.user_label_set', userLabel: 'Bob', timestamp: CMD_ISO },
    ]);
    expect(
      fake.serviceRequests.some(
        (request) =>
          request.path === '/v1/apply' &&
          request.body !== undefined &&
          request.body.includes('nowIso'),
      ),
    ).toBe(false);
  });

  test('onStartCardSession commits via service apply with session wire fields only', async () => {
    const board = boardOf(seedCard('r', 'ready', 'r', undefined, 'p1'));
    const fake = fakeHost(
      new Map([[BOARD_STORAGE_KEY, serializeBoardState(board)]]),
      [{ id: 'p1', name: 'P1', directory: '/p1' }],
      { nowIso: () => CMD_ISO },
    );
    fake.nextStartSession(async () => ({ sessionId: 'ses-1', sent: 'sent', linked: true }));
    const spy = rendererSpy();
    await createBoardReady(spy.renderer, { surface: 'panel' })(fake.host);
    const result = await spy.handlers().onStartCardSession('r');
    expect(result.board.tasks[0]?.columnId).toBe('running');
    expect(result.board.tasks[0]?.assigneeSessionId).toBe('ses-1');
    expect(asEventDrafts(eventsOf(fake))).toEqual([
      {
        kind: 'card.session_started',
        cardId: 'r',
        projectId: 'p1',
        sessionId: 'ses-1',
        timestamp: CMD_ISO,
      },
      {
        kind: 'card.run_started',
        cardId: 'r',
        sessionId: 'ses-1',
        timestamp: CMD_ISO,
      },
      {
        kind: 'card.moved',
        cardId: 'r',
        fromColumnId: 'ready',
        toColumnId: 'running',
        timestamp: CMD_ISO,
      },
    ]);
    const apply = fake.serviceRequests.find(
      (request) => request.path === '/v1/apply' && request.body?.includes('startCardSession'),
    );
    const applyBody = apply?.body;
    if (applyBody === undefined) {
      throw new Error('missing startCardSession apply body');
    }
    expect(JSON.parse(applyBody)).toEqual({
      boardSlug: 'default',
      command: {
        type: 'startCardSession',
        input: { id: 'r', projectId: 'p1', sessionId: 'ses-1' },
      },
    });
  });

  test('onServiceEvent reloads board and events', async () => {
    const fake = fakeHost(
      new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardOf(seedCard('a', 'todo')))]]),
      [],
      { nowIso: () => CMD_ISO },
    );
    const spy = rendererSpy();
    await createBoardReady(spy.renderer, { surface: 'panel' })(fake.host);
    const paints = spy.renders.length;
    await spy.handlers().onMoveCard('a', 'ready');
    fake.emitServiceEvent('kanban-flow.board-changed', { at: CMD_ISO });
    await settle();
    expect(spy.renders.length).toBeGreaterThan(paints);
    expect(spy.renders.at(-1)?.tasks[0]?.columnId).toBe('ready');
  });

  test('boardReady purity and storage.delete remain repository-only', async () => {
    const readySrc = await Bun.file('src/ui/boardReady.ts').text();
    expect(readySrc.split('saveBoard(').length - 1).toBe(0);
    expect(readySrc).not.toContain('randomUUID');
    expect(readySrc).not.toContain('toISOString');
    expect(readySrc).toMatch(/from ['"]\.\.\/host\/projects\.ts['"]/);
    const repoSrc = await Bun.file('src/store/boardRepository.ts').text();
    expect(repoSrc.split('storage.delete').length - 1).toBe(1);
    void serializeEventLog;
  });
});
