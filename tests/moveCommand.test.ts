import { describe, expect, test } from 'bun:test';
import { type BoardState, moveCard } from '../src/domain/index.ts';
import { BOARD_STORAGE_KEY, serializeBoardState } from '../src/store/index.ts';
import { createBoardReady } from '../src/ui/boardReady.ts';
import { applyBodies, boardOf, eventsOf, fakeHost, rendererSpy, seedCard } from './support/host.ts';

const MOVE_ISO = '2026-12-04T08:00:00.000Z';

async function mount(board: BoardState) {
  const fake = fakeHost(new Map([[BOARD_STORAGE_KEY, serializeBoardState(board)]]), [], {
    nowIso: () => MOVE_ISO,
  });
  const spy = rendererSpy();
  await createBoardReady(spy.renderer, { surface: 'panel' })(fake.host);
  return { fake, spy };
}

describe('move commands', () => {
  test('human move to done without summary still works through service', async () => {
    const initial = boardOf(seedCard('a', 'todo'));
    const { fake, spy } = await mount(initial);
    const next = await spy.handlers().onMoveCard('a', 'done');
    const expected = moveCard(initial, { id: 'a', columnId: 'done', nowIso: MOVE_ISO });
    expect(next).toEqual(expected);
    expect(next.tasks[0]?.columnId).toBe('done');
    expect(next.tasks[0]).not.toHaveProperty('completionSummary');
    expect(fake.setCalls).toBe(0);
    expect(eventsOf(fake)[0]).toMatchObject({
      kind: 'card.moved',
      cardId: 'a',
      toColumnId: 'done',
      timestamp: MOVE_ISO,
    });
    expect(applyBodies(fake).at(-1)).toEqual({
      boardSlug: 'default',
      command: { type: 'moveCard', input: { id: 'a', columnId: 'done' } },
    });
  });

  test('move to done succeeds with an open parent', async () => {
    const initial = boardOf(
      seedCard('p', 'todo'),
      seedCard('c', 'todo', 'c', undefined, undefined, ['p']),
    );
    const { fake, spy } = await mount(initial);
    const next = await spy.handlers().onMoveCard('c', 'done');
    expect(next.tasks.find((task) => task.id === 'c')?.columnId).toBe('done');
    expect(fake.setCalls).toBe(0);
  });

  test('boardReady keeps zero saveBoard call sites', async () => {
    const ready = await Bun.file('src/ui/boardReady.ts').text();
    expect(ready.split('saveBoard(').length - 1).toBe(0);
    expect(ready.match(/saveBoard\(/g) ?? []).toHaveLength(0);
  });
});
