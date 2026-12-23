import { describe, expect, test } from 'bun:test';
import { applyBoardCommand, type BoardState, asEventDrafts } from '../src/domain/index.ts';
import { BOARD_STORAGE_KEY, serializeBoardState } from '../src/store/index.ts';
import { createBoardReady } from '../src/ui/boardReady.ts';
import {
  applyBodies,
  boardOf,
  boardWithLabel,
  eventsOf,
  fakeHost,
  rendererSpy,
  seedCard,
} from './support/host.ts';

const COMMENT_ISO = '2026-12-04T05:00:00.000Z';

async function mount(board: BoardState) {
  const fake = fakeHost(new Map([[BOARD_STORAGE_KEY, serializeBoardState(board)]]), [], {
    nowIso: () => COMMENT_ISO,
  });
  const spy = rendererSpy();
  await createBoardReady(spy.renderer, { surface: 'panel' })(fake.host);
  return { fake, spy };
}

describe('comment and label commands', () => {
  test('onAddComment applies through service without guest storage writes', async () => {
    const initial = boardWithLabel('Ann', seedCard('a', 'todo'));
    const { fake, spy } = await mount(initial);
    const next = await spy.handlers().onAddComment('a', 'Hi');
    const expected = applyBoardCommand(initial, {
      type: 'addComment',
      input: { id: 'a', text: 'Hi', nowIso: COMMENT_ISO },
    }).board;
    expect(next).toEqual(expected);
    expect(fake.setCalls).toBe(0);
    expect(asEventDrafts(eventsOf(fake))).toEqual([
      { kind: 'card.commented', cardId: 'a', author: 'Ann', timestamp: COMMENT_ISO },
    ]);
    expect(applyBodies(fake).at(-1)).toEqual({
      boardSlug: 'default',
      command: { type: 'addComment', input: { id: 'a', text: 'Hi' } },
    });
  });

  test('onSetUserLabel applies through service and omits guest nowIso', async () => {
    const initial = boardOf(seedCard('a', 'todo'));
    const { fake, spy } = await mount(initial);
    const next = await spy.handlers().onSetUserLabel('  Ann  ');
    const expected = applyBoardCommand(initial, {
      type: 'setUserLabel',
      input: { label: '  Ann  ', nowIso: COMMENT_ISO },
    }).board;
    expect(next).toEqual(expected);
    expect(next.userLabel).toBe('Ann');
    expect(fake.setCalls).toBe(0);
    expect(asEventDrafts(eventsOf(fake))).toEqual([
      { kind: 'board.user_label_set', userLabel: 'Ann', timestamp: COMMENT_ISO },
    ]);
  });

  test('domain failures reject without storage writes and keep queue alive', async () => {
    const { fake, spy } = await mount(boardOf(seedCard('a', 'todo')));
    await expect(spy.handlers().onAddComment('missing', 'Hi')).rejects.toThrow(
      'Card not found: missing',
    );
    await expect(spy.handlers().onSetUserLabel(' ')).rejects.toThrow('User label is required');
    expect(fake.setCalls).toBe(0);
    const labeled = await spy.handlers().onSetUserLabel('Ann');
    expect(labeled.userLabel).toBe('Ann');
  });

  test('source purity keeps zero saveBoard call sites', async () => {
    const ready = await Bun.file('src/ui/boardReady.ts').text();
    expect(ready.split('saveBoard(').length - 1).toBe(0);
    expect(ready).not.toContain('randomUUID');
    expect(ready).not.toContain('toISOString');
  });
});
