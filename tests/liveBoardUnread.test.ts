import { describe, expect, test } from 'bun:test';
import { countUnreadTerminalMoves, maxEventSeq, stampEventSeqs } from '../src/domain/index.ts';
import { createBoardReady } from '../src/ui/boardReady.ts';
import { settle } from './support/dom.ts';
import { boardOf, fakeHost, rendererSpy, seedCard } from './support/host.ts';
import { serializeBoardCatalog } from '../src/store/index.ts';
import { createDefaultCatalogEntry } from '../src/domain/index.ts';

describe('unread terminal moves', () => {
  test('counts done and blocked moves beyond cursor including cascade; ignores triage and card.blocked', () => {
    const events = stampEventSeqs(0, [
      {
        kind: 'card.moved',
        cardId: 'a',
        fromColumnId: 'running',
        toColumnId: 'done',
        timestamp: 'T1',
      },
      {
        kind: 'card.moved',
        cardId: 'b',
        fromColumnId: 'todo',
        toColumnId: 'ready',
        cascade: true,
        timestamp: 'T2',
      },
      {
        kind: 'card.moved',
        cardId: 'c',
        fromColumnId: 'running',
        toColumnId: 'done',
        cascade: true,
        timestamp: 'T3',
      },
      {
        kind: 'card.moved',
        cardId: 'd',
        fromColumnId: 'running',
        toColumnId: 'blocked',
        timestamp: 'T4',
      },
      {
        kind: 'card.moved',
        cardId: 'e',
        fromColumnId: 'running',
        toColumnId: 'triage',
        timestamp: 'T5',
      },
      {
        kind: 'card.blocked',
        cardId: 'f',
        reason: 'x',
        blockType: 'needs_input',
        destination: 'blocked',
        timestamp: 'T6',
      },
    ]);
    expect(countUnreadTerminalMoves(events, 0)).toBe(3);
    expect(countUnreadTerminalMoves(events, 3)).toBe(1);
    expect(maxEventSeq(events)).toBe(6);
    expect(maxEventSeq([])).toBe(0);
  });
});

describe('panel unread badge clear', () => {
  test('panel clear sets badge null once; page never setBadge', async () => {
    const entry = createDefaultCatalogEntry(
      boardOf(seedCard('a', 'todo')),
      stampEventSeqs(0, [
        {
          kind: 'card.moved',
          cardId: 'a',
          fromColumnId: 'todo',
          toColumnId: 'done',
          timestamp: '2026-12-05T00:00:00.000Z',
        },
      ]),
    );
    const shared = {
      document: JSON.stringify(serializeBoardCatalog({ boards: [entry] })),
      idCounter: 0,
    };
    const panelFake = fakeHost(new Map(), [], { shared });
    const pageFake = fakeHost(new Map(), [], { shared });
    const panelSpy = rendererSpy();
    const pageSpy = rendererSpy();
    await createBoardReady(panelSpy.renderer, { surface: 'panel' })(panelFake.host);
    await settle();
    expect(panelFake.badgeCounts.at(-1)).toBeNull();
    await createBoardReady(pageSpy.renderer, { surface: 'page' })(pageFake.host);
    await settle();
    expect(pageFake.badgeCounts).toEqual([]);
  });
});
