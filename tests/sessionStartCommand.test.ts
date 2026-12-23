import { describe, expect, test } from 'bun:test';
import { BOARD_STORAGE_KEY, serializeBoardState } from '../src/store/index.ts';
import { createBoardReady } from '../src/ui/boardReady.ts';
import { applyBodies, boardOf, eventsOf, fakeHost, rendererSpy, seedCard } from './support/host.ts';

const START_ISO = '2026-12-04T11:00:00.000Z';

describe('session start commands through service', () => {
  test('Phase 1 reads service document and Phase 3 applies startCardSession without nowIso', async () => {
    const board = boardOf(seedCard('r', 'ready', 'Ready', undefined, 'p1'));
    const fake = fakeHost(
      new Map([[BOARD_STORAGE_KEY, serializeBoardState(board)]]),
      [{ id: 'p1', name: 'Project', directory: '/p' }],
      { nowIso: () => START_ISO },
    );
    fake.nextStartSession(async () => ({
      sessionId: 'ses-1',
      sent: 'sent',
      linked: true,
    }));
    const spy = rendererSpy();
    await createBoardReady(spy.renderer, { surface: 'panel' })(fake.host);
    const getsBefore = fake.getKeys.length;
    const result = await spy.handlers().onStartCardSession('r');
    expect(result.board.tasks[0]?.assigneeSessionId).toBe('ses-1');
    expect(
      fake.getKeys
        .slice(getsBefore)
        .filter(
          (key) =>
            key !== 'kanban-flow.selected-board-slug' && key !== 'kanban-flow.unread-cursors',
        ),
    ).toEqual([]);
    expect(fake.setCalls).toBe(0);
    expect(applyBodies(fake).at(-1)).toEqual({
      boardSlug: 'default',
      command: {
        type: 'startCardSession',
        input: { id: 'r', projectId: 'p1', sessionId: 'ses-1' },
      },
    });
    expect(eventsOf(fake).map((event) => event.kind)).toEqual([
      'card.session_started',
      'card.run_started',
      'card.moved',
    ]);
  });

  test('apply failure after host session wraps orphan-session error', async () => {
    const board = boardOf(seedCard('r', 'ready', 'Ready', undefined, 'p1'));
    const fake = fakeHost(
      new Map([[BOARD_STORAGE_KEY, serializeBoardState(board)]]),
      [{ id: 'p1', name: 'Project', directory: '/p' }],
      { nowIso: () => START_ISO },
    );
    fake.nextStartSession(async () => ({
      sessionId: 'ses-orphan',
      sent: 'sent',
      linked: true,
      worktree: {
        directory: '/wt',
        name: 'wt-orphan',
        branch: 'feat',
        status: 'ready',
      },
    }));
    const spy = rendererSpy();
    await createBoardReady(spy.renderer, { surface: 'panel' })(fake.host);
    fake.nextServiceRequest(async () => ({
      status: 200,
      body: JSON.stringify({
        boards: [{ slug: 'default', name: 'Default', description: '', archived: false }],
      }),
    }));
    fake.nextServiceRequest(async () => {
      const document = fake.serviceBoard();
      return {
        status: 200,
        body: JSON.stringify({ board: document, events: fake.serviceEventsLog() }),
      };
    });
    fake.nextServiceRequest(async () => ({
      status: 200,
      body: JSON.stringify({
        boards: [{ slug: 'default', name: 'Default', description: '', archived: false }],
      }),
    }));
    fake.nextServiceRequest(async () => {
      const document = fake.serviceBoard();
      return {
        status: 200,
        body: JSON.stringify({ board: document, events: fake.serviceEventsLog() }),
      };
    });
    fake.nextServiceRequest(async () => ({
      status: 400,
      body: JSON.stringify({ error: 'Card not found: r' }),
    }));
    await expect(spy.handlers().onStartCardSession('r')).rejects.toThrow(
      'Session ses-orphan at /wt (branch feat) was created on host, but saving the card failed: Card not found: r',
    );
  });

  test('onOpenCardSession reads service document not storage', async () => {
    const board = boardOf(
      seedCard('r', 'running', 'Ready', undefined, 'p1', undefined, 'ses-open'),
    );
    const fake = fakeHost(new Map([[BOARD_STORAGE_KEY, serializeBoardState(board)]]), [
      { id: 'p1', name: 'Project', directory: '/p' },
    ]);
    const spy = rendererSpy();
    await createBoardReady(spy.renderer, { surface: 'panel' })(fake.host);
    const getsBefore = fake.getKeys.length;
    await spy.handlers().onOpenCardSession('r');
    expect(fake.openSessionIds).toEqual(['ses-open']);
    expect(
      fake.getKeys
        .slice(getsBefore)
        .filter(
          (key) =>
            key !== 'kanban-flow.selected-board-slug' && key !== 'kanban-flow.unread-cursors',
        ),
    ).toEqual([]);
  });
});
