import { describe, expect, test } from 'bun:test';
import type { GuestSessionRecord } from '@openchamber/sdk';
import { subscribeHostSessions } from '../src/host/sessions.ts';
import { createBoardReady } from '../src/ui/boardReady.ts';
import { settle } from './support/dom.ts';
import { boardOf, deferred, fakeHost, rendererSpy, seedCard } from './support/host.ts';
import { serializeBoardCatalog } from '../src/store/index.ts';
import { createDefaultCatalogEntry } from '../src/domain/index.ts';

function sessionRecord(
  id: string,
  projectId: string,
  activity: GuestSessionRecord['activity'] = 'idle',
  outcome: GuestSessionRecord['outcome'] = null,
): GuestSessionRecord {
  return {
    id,
    title: id,
    projectId,
    directory: '/tmp',
    parentId: null,
    createdAt: 0,
    updatedAt: 0,
    archivedAt: null,
    worktree: null,
    activity,
    outcome,
    items: [],
  };
}

describe('subscribeHostSessions', () => {
  test('calls listSessions once then onSessions and unsubscribe stops push', async () => {
    const fake = fakeHost();
    const snapshots: unknown[] = [];
    fake.setSessions('p1', [sessionRecord('ses-1', 'p1')]);
    const stop = await subscribeHostSessions(fake.host, 'p1', (snapshot) => {
      snapshots.push(snapshot);
    });
    expect(fake.listSessionsCalls).toEqual(['p1']);
    expect(fake.onSessionsCalls).toEqual(['p1']);
    expect(snapshots).toHaveLength(1);
    fake.emitSessions('p1', {
      kind: 'sessions',
      projectId: 'p1',
      state: 'ready',
      coverage: [],
      sessions: [sessionRecord('ses-1', 'p1', 'running', 'completed')],
    });
    expect(snapshots).toHaveLength(2);
    stop();
    fake.emitSessions('p1', {
      kind: 'sessions',
      projectId: 'p1',
      state: 'ready',
      coverage: [],
      sessions: [],
    });
    expect(snapshots).toHaveLength(2);
  });
});

describe('live session registry', () => {
  test('subscribes for selected-board running cards before board-changed and does not apply on completed outcome', async () => {
    const board = boardOf(seedCard('r', 'running', 'R', undefined, 'p1', undefined, 'ses-1'));
    const entry = createDefaultCatalogEntry(board, []);
    const shared = {
      document: JSON.stringify(serializeBoardCatalog({ boards: [entry] })),
      idCounter: 0,
    };
    const listGate = deferred<void>();
    const fake = fakeHost(new Map(), [{ id: 'p1', name: 'P1', directory: '/p1' }], { shared });
    fake.nextListSessions(async (projectId) => {
      await listGate.promise;
      return {
        kind: 'sessions',
        projectId,
        state: 'ready',
        coverage: [],
        sessions: [sessionRecord('ses-1', projectId, 'idle', 'completed')],
      };
    });
    const spy = rendererSpy();
    const readyPromise = createBoardReady(spy.renderer, { surface: 'panel' })(fake.host);
    await settle();
    expect(fake.listSessionsCalls).toEqual(['p1']);
    expect(fake.serviceEvents.some((event) => event.topic === 'kanban-flow.board-changed')).toBe(
      false,
    );
    listGate.resolve();
    await readyPromise;
    await settle();
    expect(fake.onSessionsCalls).toEqual(['p1']);
    const appliesBefore = fake.serviceRequests.filter(
      (request) => request.path === '/v1/apply',
    ).length;
    fake.emitSessions('p1', {
      kind: 'sessions',
      projectId: 'p1',
      state: 'ready',
      coverage: [],
      sessions: [sessionRecord('ses-1', 'p1', 'idle', 'completed')],
    });
    await settle();
    expect(fake.serviceRequests.filter((request) => request.path === '/v1/apply').length).toBe(
      appliesBefore,
    );
    expect(spy.renders.at(-1)?.tasks[0]?.columnId).toBe('running');
  });

  test('a service move to review appears through the usual reload and drops the subscription', async () => {
    const card = seedCard('r', 'running', 'R', undefined, 'p1', undefined, 'ses-1');
    const documentOf = (board: ReturnType<typeof boardOf>) =>
      JSON.stringify(serializeBoardCatalog({ boards: [createDefaultCatalogEntry(board, [])] }));
    const shared = { document: documentOf(boardOf(card)), idCounter: 0 };
    const fake = fakeHost(new Map(), [{ id: 'p1', name: 'P1', directory: '/p1' }], { shared });
    fake.setSessions('p1', [sessionRecord('ses-1', 'p1', 'idle', 'completed')]);
    const spy = rendererSpy();
    await createBoardReady(spy.renderer, { surface: 'panel' })(fake.host);
    await settle();
    expect(fake.sessionsListeners.filter((entry) => entry.projectId === 'p1')).toHaveLength(1);
    const appliesBefore = fake.serviceRequests.filter((r) => r.path === '/v1/apply').length;

    // The service writes the moved card, then emits board-changed.
    shared.document = documentOf(boardOf({ ...card, columnId: 'review' }));
    fake.emitServiceEvent('kanban-flow.board-changed', { at: '2026-12-05T12:00:00.000Z' });
    await settle();

    expect(spy.renders.at(-1)?.tasks[0]?.columnId).toBe('review');
    expect(fake.sessionsListeners.filter((entry) => entry.projectId === 'p1')).toHaveLength(0);
    expect(fake.serviceRequests.filter((r) => r.path === '/v1/apply').length).toBe(appliesBefore);
  });
});
