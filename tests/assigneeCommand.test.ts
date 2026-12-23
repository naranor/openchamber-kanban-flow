import { describe, expect, test } from 'bun:test';
import type { GuestProjectsSnapshot, JsonValue } from '@openchamber/sdk';
import { applyBoardCommand, type BoardState, asEventDrafts } from '../src/domain/index.ts';
import {
  BOARD_STORAGE_KEY,
  deserializeBoardState,
  serializeBoardState,
} from '../src/store/index.ts';
import { createBoardReady } from '../src/ui/boardReady.ts';
import { settle } from './support/dom.ts';
import {
  applyBodies,
  boardOf,
  boardWithLabel,
  deferred,
  eventsOf,
  fakeHost,
  NOW_ISO,
  rendererSpy,
  seedCard,
} from './support/host.ts';

const ASSIGN_ISO = '2026-12-04T06:00:00.000Z';

async function mount(board: BoardState, nowIso = ASSIGN_ISO) {
  const fake = fakeHost(new Map([[BOARD_STORAGE_KEY, serializeBoardState(board)]]), [], {
    nowIso: () => nowIso,
  });
  const spy = rendererSpy();
  const ready = createBoardReady(spy.renderer, { surface: 'panel' });
  await ready(fake.host);
  return { fake, spy, ready };
}

describe('card assignee commands', () => {
  test('onSetCardAssignee and onClearCardAssignee persist through service apply', async () => {
    const initial = boardWithLabel('Ann', seedCard('a', 'todo'));
    const { fake, spy } = await mount(initial);
    const setsBefore = fake.setCalls;

    const assigned = await spy.handlers().onSetCardAssignee('a', 'p1');
    const expectedAssigned = applyBoardCommand(initial, {
      type: 'setCardAssignee',
      input: { id: 'a', projectId: 'p1', nowIso: ASSIGN_ISO },
    }).board;
    expect(assigned).toEqual(expectedAssigned);
    expect(fake.setCalls).toBe(setsBefore);
    expect(asEventDrafts(eventsOf(fake))).toEqual([
      { kind: 'card.assigned', cardId: 'a', projectId: 'p1', timestamp: ASSIGN_ISO },
    ]);
    expect(applyBodies(fake).at(-1)).toEqual({
      boardSlug: 'default',
      command: { type: 'setCardAssignee', input: { id: 'a', projectId: 'p1' } },
    });

    const cleared = await spy.handlers().onClearCardAssignee('a');
    const expectedCleared = applyBoardCommand(expectedAssigned, {
      type: 'clearCardAssignee',
      input: { id: 'a', nowIso: ASSIGN_ISO },
    }).board;
    expect(cleared).toEqual(expectedCleared);
    expect('assigneeProjectId' in (cleared.tasks[0] ?? {})).toBe(false);
    expect(fake.setCalls).toBe(setsBefore);
    expect(fake.serviceBoard()).toEqual(expectedCleared);
  });

  test('idempotent repeats on set and clear keep event log unchanged on no-op', async () => {
    const initial = boardOf(seedCard('a', 'todo', 'a', undefined, 'p1'));
    const { fake, spy } = await mount(initial);

    const assignedAgain = await spy.handlers().onSetCardAssignee('a', 'p1');
    expect(assignedAgain.tasks[0]?.assigneeProjectId).toBe('p1');
    expect(assignedAgain.tasks[0]?.updatedAtIso).toBe(ASSIGN_ISO);
    expect(asEventDrafts(eventsOf(fake))).toEqual([]);
    expect(fake.setCalls).toBe(0);

    const clearedOnce = await spy.handlers().onClearCardAssignee('a');
    expect('assigneeProjectId' in (clearedOnce.tasks[0] ?? {})).toBe(false);
    expect(asEventDrafts(eventsOf(fake))).toEqual([
      { kind: 'card.unassigned', cardId: 'a', previousProjectId: 'p1', timestamp: ASSIGN_ISO },
    ]);

    const clearedAgain = await spy.handlers().onClearCardAssignee('a');
    expect(clearedAgain).toEqual(clearedOnce);
    expect(eventsOf(fake)).toHaveLength(1);
  });

  test('blank projectId and missing card reject without guest storage writes', async () => {
    const { fake, spy } = await mount(boardOf(seedCard('a', 'todo')));
    await expect(spy.handlers().onSetCardAssignee('a', ' ')).rejects.toThrow(
      'Project id is required',
    );
    await expect(spy.handlers().onClearCardAssignee('missing')).rejects.toThrow(
      'Card not found: missing',
    );
    expect(fake.setCalls).toBe(0);
  });

  test('shares tail queue with onCreateCard through service apply', async () => {
    const { fake, spy } = await mount(boardOf(seedCard('a', 'todo')), NOW_ISO);
    const createRun = spy.handlers().onCreateCard('todo', 'New');
    const assignRun = spy.handlers().onSetCardAssignee('a', 'p1');
    await settle();
    const created = await createRun;
    const assigned = await assignRun;
    expect(created.tasks.some((task) => task.title === 'New')).toBe(true);
    expect(assigned.tasks.find((task) => task.id === 'a')?.assigneeProjectId).toBe('p1');
    expect(fake.setCalls).toBe(0);
    expect(
      applyBodies(fake).some(
        (body) => (body as { command: { type: string } }).command.type === 'createCard',
      ),
    ).toBe(true);
  });

  test('overlapping panel and page reads let last writer win without refreshing panel', async () => {
    const store = new Map<string, JsonValue>([
      [BOARD_STORAGE_KEY, serializeBoardState(boardOf(seedCard('a', 'todo')))],
    ]);
    const shared = { document: undefined as string | undefined, idCounter: 0 };
    const panelHost = fakeHost(store, [], { nowIso: () => ASSIGN_ISO, shared });
    const pageHost = fakeHost(store, [], { nowIso: () => ASSIGN_ISO, shared });
    const panelSpy = rendererSpy();
    const pageSpy = rendererSpy();
    await createBoardReady(panelSpy.renderer, { surface: 'panel' })(panelHost.host);
    await createBoardReady(pageSpy.renderer, { surface: 'page' })(pageHost.host);

    const panelBoard = await panelSpy.handlers().onSetCardAssignee('a', 'p1');
    const pageBoard = await pageSpy.handlers().onSetCardAssignee('a', 'p2');
    expect(pageBoard.tasks[0]?.assigneeProjectId).toBe('p2');
    expect(panelBoard.tasks[0]?.assigneeProjectId).toBe('p1');
  });

  test('ready host project subscription wiring starts before migrate courier storage reads', async () => {
    const pendingHost = fakeHost(
      new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardOf(seedCard('a', 'todo')))]]),
    );
    const pendingSpy = rendererSpy();
    let keysAtPendingOnProjects = -1;
    const pendingUnsub = deferred<() => void>();
    pendingHost.nextOnProjects(async () => {
      keysAtPendingOnProjects = pendingHost.getKeys.length;
      return pendingUnsub.promise;
    });
    const readyPromise = createBoardReady(pendingSpy.renderer, { surface: 'panel' })(
      pendingHost.host,
    );
    expect(keysAtPendingOnProjects).toBe(0);
    pendingUnsub.resolve(() => {
      pendingHost.unsubscribeCalls += 1;
    });
    await readyPromise;
    expect(pendingSpy.renders.length).toBeGreaterThan(0);
  });

  test('source keeps zero saveBoard calls, no clocks, direct projects import', async () => {
    const ready = await Bun.file('src/ui/boardReady.ts').text();
    expect(ready.split('saveBoard(').length - 1).toBe(0);
    expect(ready).not.toContain('randomUUID');
    expect(ready).not.toContain('toISOString');
    expect(ready).toMatch(/from ['"]\.\.\/host\/projects\.ts['"]/);
  });

  test('service event reloads assignee state on open guest', async () => {
    const { fake, spy } = await mount(boardOf(seedCard('a', 'todo')));
    const paints = spy.renders.length;
    await spy.handlers().onSetCardAssignee('a', 'p1');
    fake.emitServiceEvent('kanban-flow.board-changed', { at: ASSIGN_ISO });
    await settle();
    expect(spy.renders.length).toBeGreaterThan(paints);
    const latest = spy.renders.at(-1);
    expect(latest).toBeDefined();
    if (latest === undefined) {
      throw new Error('missing reload paint');
    }
    expect(deserializeBoardState(serializeBoardState(latest)).tasks[0]?.assigneeProjectId).toBe(
      'p1',
    );
    void (0 as unknown as GuestProjectsSnapshot);
  });
});
