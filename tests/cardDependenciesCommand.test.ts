import { describe, expect, test } from 'bun:test';
import type { BoardState } from '../src/domain/index.ts';
import { BOARD_STORAGE_KEY, serializeBoardState } from '../src/store/index.ts';
import { createBoardReady } from '../src/ui/boardReady.ts';
import {
  applyBodies,
  boardWithLabel,
  eventsOf,
  fakeHost,
  rendererSpy,
  seedCard,
  type SharedServiceState,
} from './support/host.ts';

const DEP_ISO = '2026-12-04T10:00:00.000Z';

async function mount(board: BoardState) {
  const fake = fakeHost(new Map([[BOARD_STORAGE_KEY, serializeBoardState(board)]]), [], {
    nowIso: () => DEP_ISO,
  });
  const spy = rendererSpy();
  await createBoardReady(spy.renderer, { surface: 'panel' })(fake.host);
  return { fake, spy };
}

describe('dependency link and unlink commands', () => {
  test('link and unlink persist through service and keep userLabel/filters', async () => {
    const initial = {
      ...boardWithLabel('Ann', seedCard('p', 'todo'), seedCard('c', 'ready')),
      filters: { search: 'c' },
    };
    const { fake, spy } = await mount(initial);
    const linked = await spy.handlers().onLinkCardParent('c', 'p');
    expect(linked.userLabel).toBe('Ann');
    expect(linked.filters).toEqual({ search: 'c' });
    expect(linked.tasks.find((task) => task.id === 'c')?.columnId).toBe('ready');
    expect(linked.tasks.find((task) => task.id === 'c')?.parentIds).toEqual(['p']);
    expect(fake.setCalls).toBe(0);
    expect(eventsOf(fake)[0]).toMatchObject({
      kind: 'card.linked',
      cardId: 'c',
      parentId: 'p',
      timestamp: DEP_ISO,
    });
    expect(applyBodies(fake).at(-1)).toEqual({
      boardSlug: 'default',
      command: { type: 'linkCardParent', input: { childId: 'c', parentId: 'p' } },
    });

    const unlinked = await spy.handlers().onUnlinkCardParent('c', 'p');
    expect(unlinked.tasks.find((task) => task.id === 'c')?.parentIds).toBeUndefined();
    expect(fake.setCalls).toBe(0);
  });

  test('domain cycle rejection writes nothing and keeps queue alive', async () => {
    const initial = boardWithLabel('Ann', seedCard('x', 'todo'), seedCard('y', 'todo'));
    const { fake, spy } = await mount(initial);
    const linked = await spy.handlers().onLinkCardParent('y', 'x');
    expect(linked.tasks.find((task) => task.id === 'y')?.parentIds).toEqual(['x']);
    await expect(spy.handlers().onLinkCardParent('x', 'y')).rejects.toThrow(
      'Dependency cycle detected',
    );
    expect(fake.setCalls).toBe(0);
  });

  test('cross-surface shared service and zero saveBoard sites', async () => {
    const store = new Map([
      [
        BOARD_STORAGE_KEY,
        serializeBoardState(boardWithLabel('Ann', seedCard('x', 'todo'), seedCard('y', 'todo'))),
      ],
    ]);
    const shared: SharedServiceState = { document: undefined, idCounter: 0 };
    const panelHost = fakeHost(store, [], { nowIso: () => DEP_ISO, shared });
    const pageHost = fakeHost(store, [], { nowIso: () => DEP_ISO, shared });
    const panelSpy = rendererSpy();
    const pageSpy = rendererSpy();
    await createBoardReady(panelSpy.renderer, { surface: 'panel' })(panelHost.host);
    await createBoardReady(pageSpy.renderer, { surface: 'page' })(pageHost.host);
    const linked = await panelSpy.handlers().onLinkCardParent('y', 'x');
    expect(linked.tasks.find((task) => task.id === 'y')?.parentIds).toEqual(['x']);
    await expect(pageSpy.handlers().onLinkCardParent('x', 'y')).rejects.toThrow(
      'Dependency cycle detected',
    );
    expect(panelHost.setCalls).toBe(0);
    const readySrc = await Bun.file('src/ui/boardReady.ts').text();
    expect(readySrc.split('saveBoard(').length - 1).toBe(0);
  });
});
