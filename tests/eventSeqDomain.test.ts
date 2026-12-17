import { describe, expect, test } from 'bun:test';
import {
  applyBoardCommand,
  asEventDrafts,
  createEmptyBoard,
  createEmptyCatalog,
  applyBoardCatalogCommand,
  isContiguousEventSeq,
  stampEventSeqs,
} from '../src/domain/index.ts';
import { deserializeEventLog, serializeEventLog } from '../src/store/index.ts';

const NOW = '2026-12-05T00:00:00.000Z';

describe('event seq domain', () => {
  test('stampEventSeqs assigns contiguous seq from prior length', () => {
    const stamped = stampEventSeqs(3, [
      { kind: 'card.heartbeat', cardId: 'a', timestamp: NOW },
      { kind: 'card.heartbeat', cardId: 'b', timestamp: NOW },
    ]);
    expect(stamped.map((event) => event.seq)).toEqual([4, 5]);
    expect(isContiguousEventSeq(stampEventSeqs(0, asEventDrafts(stamped)))).toBe(true);
  });

  test('applyBoardCommand stamps from priorEventCount', () => {
    const board = createEmptyBoard();
    const created = applyBoardCommand(
      board,
      {
        type: 'createCard',
        input: { id: 'a', title: 'A', columnId: 'todo', nowIso: NOW },
      },
      2,
    );
    expect(created.events.map((event) => event.seq)).toEqual([3]);
  });

  test('catalog createBoard stamps seq 1', () => {
    const result = applyBoardCatalogCommand(createEmptyCatalog(), {
      type: 'createBoard',
      input: { slug: 'ops', name: 'Ops', description: '', nowIso: NOW },
    });
    expect(result.entry.events[0]?.seq).toBe(1);
  });

  test('guest deserialize renumbers a missing seq', () => {
    expect(
      deserializeEventLog({
        events: [
          {
            kind: 'card.moved',
            cardId: 'a',
            fromColumnId: 'todo',
            toColumnId: 'done',
            timestamp: NOW,
          },
        ],
      }),
    ).toEqual([
      {
        kind: 'card.moved',
        cardId: 'a',
        fromColumnId: 'todo',
        toColumnId: 'done',
        timestamp: NOW,
        seq: 1,
      },
    ]);
  });

  test('serialize emits seq on every event', () => {
    const encoded = serializeEventLog([
      { kind: 'card.created', cardId: 'a', columnId: 'todo', timestamp: NOW },
    ]) as { events: Array<Record<string, unknown>> };
    expect(encoded.events[0]?.seq).toBe(1);
  });
});
