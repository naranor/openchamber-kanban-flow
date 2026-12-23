import { describe, expect, test } from 'bun:test';
import { applyBoardCommand, type BoardState } from '../src/domain/index.ts';
import { BOARD_STORAGE_KEY, serializeBoardState } from '../src/store/index.ts';
import { createBoardReady } from '../src/ui/boardReady.ts';
import { applyBodies, boardOf, eventsOf, fakeHost, rendererSpy, seedCard } from './support/host.ts';

const EDIT_ISO = '2026-12-04T07:00:00.000Z';

async function mount(board: BoardState) {
  const fake = fakeHost(new Map([[BOARD_STORAGE_KEY, serializeBoardState(board)]]), [], {
    nowIso: () => EDIT_ISO,
  });
  const spy = rendererSpy();
  await createBoardReady(spy.renderer, { surface: 'panel' })(fake.host);
  return { fake, spy };
}

describe('edit commands', () => {
  test('onUpdateCard applies through service without guest clocks or storage writes', async () => {
    const initial = boardOf(seedCard('a', 'todo'));
    const { fake, spy } = await mount(initial);
    const next = await spy.handlers().onUpdateCard('a', {
      title: 'Renamed',
      description: 'D',
      priorityText: '1',
    });
    const expected = applyBoardCommand(initial, {
      type: 'updateCard',
      input: {
        id: 'a',
        title: 'Renamed',
        description: 'D',
        priorityText: '1',
        nowIso: EDIT_ISO,
      },
    }).board;
    expect(next).toEqual(expected);
    expect(fake.setCalls).toBe(0);
    expect(eventsOf(fake)[0]).toMatchObject({
      kind: 'card.updated',
      cardId: 'a',
      timestamp: EDIT_ISO,
    });
    expect(applyBodies(fake).at(-1)).toEqual({
      boardSlug: 'default',
      command: {
        type: 'updateCard',
        input: { id: 'a', title: 'Renamed', description: 'D', priorityText: '1' },
      },
    });
  });

  test('missing card rejects without storage writes', async () => {
    const { fake, spy } = await mount(boardOf(seedCard('a', 'todo')));
    await expect(
      spy.handlers().onUpdateCard('missing', {
        title: 'X',
        description: '',
        priorityText: '',
      }),
    ).rejects.toThrow('Card not found: missing');
    expect(fake.setCalls).toBe(0);
  });

  test('boardReady keeps zero saveBoard call sites', async () => {
    const ready = await Bun.file('src/ui/boardReady.ts').text();
    expect(ready.split('saveBoard(').length - 1).toBe(0);
  });
});
