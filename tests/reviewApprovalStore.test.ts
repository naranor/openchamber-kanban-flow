import { describe, expect, test } from 'bun:test';
import type { JsonValue } from '@openchamber/sdk';
import type { BoardEvent } from '../src/domain/index.ts';
import {
  BOARD_STORAGE_KEY,
  createHostBoardRepository,
  deserializeBoardCatalog,
  deserializeEventLog,
  EVENT_LOG_STORAGE_KEY,
  serializeEventLog,
} from '../src/store/index.ts';
import { boardOf, fakeHost, seedCard } from './support/host.ts';

const created = {
  kind: 'card.created' as const,
  cardId: 'a',
  columnId: 'todo' as const,
  timestamp: 'T',
};

const moved = {
  kind: 'card.moved' as const,
  cardId: 'a',
  fromColumnId: 'todo' as const,
  toColumnId: 'ready' as const,
  timestamp: 'T2',
};

describe('review verdict event storage', () => {
  test('parses and serializes review approved and rejected, stripping unknown keys', () => {
    const raw = {
      events: [
        {
          kind: 'card.review_approved',
          cardId: 'a',
          summary: '  verified  ',
          timestamp: 'time',
          seq: 4,
          extra: true,
        },
        {
          kind: 'card.review_approved',
          cardId: 'a',
          timestamp: 'time',
          seq: 9,
        },
        {
          kind: 'card.review_rejected',
          cardId: 'a',
          reason: '  fix  ',
          timestamp: 'time',
          seq: 1,
          extra: 1,
        },
      ],
    } as unknown as JsonValue;
    const loaded = deserializeEventLog(raw);
    expect(loaded).toEqual([
      {
        kind: 'card.review_approved',
        cardId: 'a',
        summary: '  verified  ',
        timestamp: 'time',
        seq: 1,
      },
      {
        kind: 'card.review_approved',
        cardId: 'a',
        timestamp: 'time',
        seq: 2,
      },
      {
        kind: 'card.review_rejected',
        cardId: 'a',
        reason: '  fix  ',
        timestamp: 'time',
        seq: 3,
      },
    ]);
    const encoded = serializeEventLog(loaded) as { events: Array<Record<string, unknown>> };
    expect(Object.keys(encoded.events[0] ?? {})).toEqual([
      'kind',
      'cardId',
      'summary',
      'timestamp',
      'seq',
    ]);
    expect(Object.keys(encoded.events[1] ?? {})).toEqual(['kind', 'cardId', 'timestamp', 'seq']);
    expect(Object.keys(encoded.events[2] ?? {})).toEqual([
      'kind',
      'cardId',
      'reason',
      'timestamp',
      'seq',
    ]);
    expect(deserializeEventLog(serializeEventLog(loaded))).toEqual(loaded);
  });

  test('rejects a blank review rejection reason on serialize and skips it on load', () => {
    const blank = {
      kind: 'card.review_rejected',
      cardId: 'a',
      reason: '   ',
      timestamp: 'time',
      seq: 1,
    } as unknown as BoardEvent;
    expect(() => serializeEventLog([blank])).toThrow('Invalid event log in storage');
    expect(deserializeEventLog({ events: [blank] } as unknown as JsonValue)).toEqual([]);
  });
});

describe('tolerant event log loader', () => {
  test('skips a removed kind and renumbers the survivors', () => {
    expect(
      deserializeEventLog({
        events: [
          { ...created, seq: 1 },
          {
            kind: 'card.review_returned',
            cardId: 'a',
            reason: 'old',
            timestamp: 'T',
            seq: 2,
          },
          { ...moved, seq: 3 },
        ],
      } as unknown as JsonValue),
    ).toEqual([
      { ...created, seq: 1 },
      { ...moved, seq: 2 },
    ]);
  });

  test('skips a malformed known event and a null entry', () => {
    expect(
      deserializeEventLog({
        events: [
          { ...created, seq: 1 },
          { kind: 'card.created', cardId: ' ', columnId: 'todo', timestamp: 'T', seq: 2 },
          null,
          { ...moved, seq: 4 },
        ],
      } as unknown as JsonValue),
    ).toEqual([
      { ...created, seq: 1 },
      { ...moved, seq: 2 },
    ]);
  });

  test('renumbers broken stored sequence numbers', () => {
    expect(
      deserializeEventLog({
        events: [
          { ...created, seq: 1 },
          { ...created, cardId: 'b', seq: 1 },
          { ...moved, seq: 5 },
        ],
      } as unknown as JsonValue),
    ).toEqual([
      { ...created, seq: 1 },
      { ...created, cardId: 'b', seq: 2 },
      { ...moved, seq: 3 },
    ]);
  });

  test('loads a string or a record without events as an empty log', () => {
    expect(deserializeEventLog('bad' as unknown as JsonValue)).toEqual([]);
    expect(deserializeEventLog({ extra: 1 } as unknown as JsonValue)).toEqual([]);
    expect(deserializeEventLog({ events: null } as unknown as JsonValue)).toEqual([]);
  });

  test('saveBoard appends after a malformed log entry with the next seq', async () => {
    const prior = {
      events: [
        { ...created, seq: 1 },
        { kind: 'card.unknown', cardId: 'a', timestamp: 'T' },
      ],
    } as unknown as JsonValue;
    const appended: BoardEvent = { ...moved, seq: 99 };
    const fake = fakeHost(new Map([[EVENT_LOG_STORAGE_KEY, prior]]));
    const saved = await createHostBoardRepository(fake.host.storage).saveBoard(
      BOARD_STORAGE_KEY,
      boardOf(seedCard('a', 'ready')),
      { eventsKey: EVENT_LOG_STORAGE_KEY, appendedEvents: [appended] },
    );
    expect(saved).toEqual([
      { ...created, seq: 1 },
      { ...moved, seq: 2 },
    ]);
  });

  test('serializeEventLog still rejects an unknown kind', () => {
    expect(() =>
      serializeEventLog([
        { kind: 'card.unknown', cardId: 'a', timestamp: 'T', seq: 1 },
      ] as unknown as readonly BoardEvent[]),
    ).toThrow('Invalid event log in storage');
  });

  test('catalog loader skips a removed kind and renumbers', () => {
    const catalog = deserializeBoardCatalog({
      boards: [
        {
          slug: 'default',
          name: 'Default',
          description: '',
          board: { tasks: [] },
          events: [
            {
              kind: 'card.review_returned',
              cardId: 'a',
              reason: 'old',
              timestamp: 'T',
              seq: 1,
            },
            { ...created, seq: 8 },
          ],
        },
      ],
    } as unknown as JsonValue);
    expect(catalog.boards[0]?.events).toEqual([{ ...created, seq: 1 }]);
  });
});
