import { stampEventSeqs } from '../src/domain/index.ts';
import { describe, expect, test } from 'bun:test';
import { GUEST_STORAGE_VALUE_BYTES, type JsonValue } from '@openchamber/sdk';
import type { BoardEvent } from '../src/domain/index.ts';
import * as storeBarrel from '../src/store/index.ts';
import {
  BOARD_STORAGE_KEY,
  createHostBoardRepository,
  deserializeBoardState,
  deserializeEventLog,
  EVENT_LOG_STORAGE_KEY,
  serializeBoardState,
  serializeEventLog,
} from '../src/store/index.ts';
import { boardOf, fakeHost, seedCard } from './support/host.ts';

describe('event log key, deserialization, and serialization', () => {
  test('exports EVENT_LOG_STORAGE_KEY and loads absent/empty event log without writing', async () => {
    expect(EVENT_LOG_STORAGE_KEY).toBe('kanban-flow.events');
    expect(storeBarrel.EVENT_LOG_STORAGE_KEY).toBe('kanban-flow.events');

    expect(deserializeEventLog(undefined)).toEqual([]);
    expect(deserializeEventLog({ events: [], extra: 1 } as unknown as JsonValue)).toEqual([]);

    const fake = fakeHost();
    const repo = createHostBoardRepository(fake.host.storage);
    expect(await repo.loadEvents(EVENT_LOG_STORAGE_KEY)).toEqual([]);
    expect(fake.getKeys).toEqual([EVENT_LOG_STORAGE_KEY]);
    expect(fake.setCalls).toBe(0);
    expect(fake.deleteCalls).toBe(0);
  });

  test('round-trips all 9 variants preserving whitespace verbatim, stripping unknown keys, keeping canonical keys, tolerating orphans, and loading oversize logs', async () => {
    const events = stampEventSeqs(0, [
      { kind: 'card.created', cardId: ' gone ', columnId: 'todo', timestamp: ' T1 ' },
      { kind: 'card.updated', cardId: 'c1', changedFields: ['title', 'priority'], timestamp: 'T2' },
      { kind: 'card.updated', cardId: 'c1', timestamp: 'T3' },
      {
        kind: 'card.moved',
        cardId: 'c1',
        fromColumnId: 'todo',
        toColumnId: 'ready',
        timestamp: 'T4',
      },
      {
        kind: 'card.moved',
        cardId: 'c1',
        fromColumnId: 'ready',
        toColumnId: 'todo',
        cascade: true,
        timestamp: 'T5',
      },
      { kind: 'card.commented', cardId: 'c1', author: ' Ann ', timestamp: 'T6' },
      { kind: 'card.assigned', cardId: 'c1', projectId: ' p1 ', timestamp: 'T7' },
      {
        kind: 'card.assigned',
        cardId: 'c1',
        projectId: 'p2',
        previousProjectId: ' p1 ',
        timestamp: 'T8',
      },
      { kind: 'card.unassigned', cardId: 'c1', previousProjectId: 'p2', timestamp: 'T9' },
      {
        kind: 'card.unassigned',
        cardId: 'c1',
        previousProjectId: 'p2',
        previousSessionId: ' ses-1 ',
        timestamp: 'T9b',
      },
      {
        kind: 'card.session_started',
        cardId: 'c1',
        sessionId: ' ses-2 ',
        projectId: ' p2 ',
        timestamp: 'T9c',
      },
      { kind: 'card.linked', cardId: 'c1', parentId: ' goneParent ', timestamp: 'T10' },
      { kind: 'card.unlinked', cardId: 'c1', parentId: ' goneParent ', timestamp: 'T11' },
      { kind: 'board.user_label_set', userLabel: ' Ann ', timestamp: 'T12' },
    ]);
    const encoded = serializeEventLog(events) as { events: Array<Record<string, unknown>> };
    expect(Object.keys(encoded.events[0] ?? {})).toEqual([
      'kind',
      'cardId',
      'columnId',
      'timestamp',
      'seq',
    ]);
    expect(Object.keys(encoded.events[1] ?? {})).toEqual([
      'kind',
      'cardId',
      'changedFields',
      'timestamp',
      'seq',
    ]);
    expect(Object.keys(encoded.events[2] ?? {})).toEqual(['kind', 'cardId', 'timestamp', 'seq']);
    expect(Object.keys(encoded.events[3] ?? {})).toEqual([
      'kind',
      'cardId',
      'fromColumnId',
      'toColumnId',
      'timestamp',
      'seq',
    ]);
    expect(Object.keys(encoded.events[4] ?? {})).toEqual([
      'kind',
      'cardId',
      'fromColumnId',
      'toColumnId',
      'cascade',
      'timestamp',
      'seq',
    ]);
    expect(Object.keys(encoded.events[5] ?? {})).toEqual([
      'kind',
      'cardId',
      'author',
      'timestamp',
      'seq',
    ]);
    expect(Object.keys(encoded.events[6] ?? {})).toEqual([
      'kind',
      'cardId',
      'projectId',
      'timestamp',
      'seq',
    ]);
    expect(Object.keys(encoded.events[7] ?? {})).toEqual([
      'kind',
      'cardId',
      'projectId',
      'previousProjectId',
      'timestamp',
      'seq',
    ]);
    expect(Object.keys(encoded.events[8] ?? {})).toEqual([
      'kind',
      'cardId',
      'previousProjectId',
      'timestamp',
      'seq',
    ]);
    expect(Object.keys(encoded.events[9] ?? {})).toEqual([
      'kind',
      'cardId',
      'previousProjectId',
      'previousSessionId',
      'timestamp',
      'seq',
    ]);
    expect(Object.keys(encoded.events[10] ?? {})).toEqual([
      'kind',
      'cardId',
      'sessionId',
      'projectId',
      'timestamp',
      'seq',
    ]);
    expect(Object.keys(encoded.events[11] ?? {})).toEqual([
      'kind',
      'cardId',
      'parentId',
      'timestamp',
      'seq',
    ]);
    expect(Object.keys(encoded.events[12] ?? {})).toEqual([
      'kind',
      'cardId',
      'parentId',
      'timestamp',
      'seq',
    ]);
    expect(Object.keys(encoded.events[13] ?? {})).toEqual([
      'kind',
      'userLabel',
      'timestamp',
      'seq',
    ]);

    // Unknown per-event fields (including cascade on card.created and sessionId/previousSessionId on unrelated kinds) are stripped cleanly
    const withUnknown = {
      events: [
        {
          kind: 'card.created',
          cardId: 'c1',
          columnId: 'todo',
          timestamp: 'T1',
          seq: 1,
          cascade: false,
          sessionId: 123,
          extra: 1,
        },
        ...encoded.events
          .slice(1)
          .map((entry) =>
            entry.kind === 'card.assigned'
              ? { ...entry, previousSessionId: '', unknownKey: true }
              : { ...entry, unknownKey: true },
          ),
      ],
    } as unknown as JsonValue;
    const roundTripped = deserializeEventLog(withUnknown);
    expect(roundTripped).toEqual([
      { kind: 'card.created', cardId: 'c1', columnId: 'todo', timestamp: 'T1', seq: 1 },
      ...events.slice(1),
    ]);
    expect('cascade' in (roundTripped[0] ?? {})).toBe(false);
    expect(JSON.stringify(serializeEventLog(roundTripped))).toBe(
      JSON.stringify(
        serializeEventLog([
          { kind: 'card.created', cardId: 'c1', columnId: 'todo', timestamp: 'T1', seq: 1 },
          ...events.slice(1),
        ]),
      ),
    );

    // Oversize valid log still loads on read
    const bigRaw = serializeEventLog([
      {
        kind: 'card.created',
        cardId: 'big-id',
        columnId: 'todo',
        timestamp: 't'.repeat(GUEST_STORAGE_VALUE_BYTES),
        seq: 1,
      },
    ]);
    const bigHost = fakeHost(new Map([[EVENT_LOG_STORAGE_KEY, bigRaw]]));
    expect(
      await createHostBoardRepository(bigHost.host.storage).loadEvents(EVENT_LOG_STORAGE_KEY),
    ).toHaveLength(1);
  });

  test('skips invalid payloads, non-object entries, and malformed variant fields', async () => {
    for (const top of [null, [], 'bad', 42, {}, { events: null }, { events: 'bad' }]) {
      expect(deserializeEventLog(top as unknown as JsonValue)).toEqual([]);
      const fake = fakeHost(new Map([[EVENT_LOG_STORAGE_KEY, top as unknown as JsonValue]]));
      expect(
        await createHostBoardRepository(fake.host.storage).loadEvents(EVENT_LOG_STORAGE_KEY),
      ).toEqual([]);
    }

    for (const nonObj of [null, [], 42, 'str']) {
      expect(deserializeEventLog({ events: [nonObj] } as unknown as JsonValue)).toEqual([]);
      expect(() => serializeEventLog([nonObj] as unknown as readonly BoardEvent[])).toThrow(
        'Invalid event log in storage',
      );
    }

    const malformed: unknown[] = [
      { kind: 'card.unknown', cardId: 'c1', timestamp: 'T' },
      { kind: 'card.created', cardId: ' ', columnId: 'todo', timestamp: 'T' },
      { kind: 'card.created', cardId: 7, columnId: 'todo', timestamp: 'T' },
      { kind: 'card.created', cardId: 'c1', timestamp: 'T' },
      { kind: 'card.created', cardId: 'c1', columnId: 'nope', timestamp: 'T' },
      { kind: 'card.created', cardId: 'c1', columnId: 'todo', timestamp: '   ' },
      { kind: 'card.updated', cardId: 'c1', changedFields: [], timestamp: 'T' },
      {
        kind: 'card.updated',
        cardId: 'c1',
        changedFields: ['description', 'title'],
        timestamp: 'T',
      },
      { kind: 'card.updated', cardId: 'c1', changedFields: ['title', 'title'], timestamp: 'T' },
      { kind: 'card.updated', cardId: 'c1', changedFields: 'title', timestamp: 'T' },
      {
        kind: 'card.moved',
        cardId: 'c1',
        fromColumnId: 'todo',
        toColumnId: 'todo',
        timestamp: 'T',
      },
      {
        kind: 'card.moved',
        cardId: 'c1',
        fromColumnId: 'nope',
        toColumnId: 'todo',
        timestamp: 'T',
      },
      {
        kind: 'card.moved',
        cardId: 'c1',
        fromColumnId: 'todo',
        toColumnId: 'ready',
        cascade: false,
        timestamp: 'T',
      },
      {
        kind: 'card.moved',
        cardId: 'c1',
        fromColumnId: 'todo',
        toColumnId: 'ready',
        cascade: 'true',
        timestamp: 'T',
      },
      {
        kind: 'card.moved',
        cardId: 'c1',
        fromColumnId: 'todo',
        toColumnId: 'running',
        cascade: true,
        timestamp: 'T',
      },
      {
        kind: 'card.moved',
        cardId: 'c1',
        fromColumnId: 'done',
        toColumnId: 'archived',
        cascade: true,
        timestamp: 'T',
      },
      { kind: 'card.commented', cardId: 'c1', author: 1, timestamp: 'T' },
      { kind: 'card.commented', cardId: 'c1', author: '   ', timestamp: 'T' },
      { kind: 'card.assigned', cardId: 'c1', projectId: ' ', timestamp: 'T' },
      {
        kind: 'card.assigned',
        cardId: 'c1',
        projectId: 'p1',
        previousProjectId: '  ',
        timestamp: 'T',
      },
      {
        kind: 'card.assigned',
        cardId: 'c1',
        projectId: 'p1',
        previousProjectId: 7,
        timestamp: 'T',
      },
      {
        kind: 'card.assigned',
        cardId: 'c1',
        projectId: 'p1',
        previousProjectId: 'p1',
        timestamp: 'T',
      },
      { kind: 'card.unassigned', cardId: 'c1', timestamp: 'T' },
      { kind: 'card.unassigned', cardId: 'c1', previousProjectId: ' ', timestamp: 'T' },
      { kind: 'card.unassigned', cardId: 'c1', previousProjectId: 9, timestamp: 'T' },
      {
        kind: 'card.unassigned',
        cardId: 'c1',
        previousProjectId: 'p1',
        previousSessionId: null,
        timestamp: 'T',
      },
      {
        kind: 'card.unassigned',
        cardId: 'c1',
        previousProjectId: 'p1',
        previousSessionId: '   ',
        timestamp: 'T',
      },
      {
        kind: 'card.unassigned',
        cardId: 'c1',
        previousProjectId: 'p1',
        previousSessionId: 12,
        timestamp: 'T',
      },
      {
        kind: 'card.session_started',
        cardId: ' ',
        sessionId: 'ses-1',
        projectId: 'p1',
        timestamp: 'T',
      },
      {
        kind: 'card.session_started',
        cardId: 'c1',
        sessionId: ' ',
        projectId: 'p1',
        timestamp: 'T',
      },
      {
        kind: 'card.session_started',
        cardId: 'c1',
        sessionId: 42,
        projectId: 'p1',
        timestamp: 'T',
      },
      {
        kind: 'card.session_started',
        cardId: 'c1',
        sessionId: 'ses-1',
        projectId: ' ',
        timestamp: 'T',
      },
      {
        kind: 'card.session_started',
        cardId: 'c1',
        sessionId: 'ses-1',
        projectId: 'p1',
        timestamp: ' ',
      },
      { kind: 'card.linked', cardId: 'c1', parentId: 'c1', timestamp: 'T' },
      { kind: 'card.unlinked', cardId: 'c1', parentId: 'c1', timestamp: 'T' },
      { kind: 'card.unlinked', cardId: 'c1', parentId: ' ', timestamp: 'T' },
      { kind: 'board.user_label_set', userLabel: '   ', timestamp: 'T' },
      { kind: 'board.user_label_set', userLabel: 'Ann', cardId: 'c1', timestamp: 'T' },
    ];
    for (const item of malformed) {
      expect(deserializeEventLog({ events: [item] } as unknown as JsonValue)).toEqual([]);
      expect(() => serializeEventLog([item] as unknown as readonly BoardEvent[])).toThrow(
        'Invalid event log in storage',
      );
    }

    // Explicit undefined optional fields are skipped on load and omitted by serializeEventLog
    const undefinedOptionals = stampEventSeqs(0, [
      {
        kind: 'card.updated',
        cardId: 'c1',
        changedFields: undefined,
        timestamp: 'T',
      } as unknown as BoardEvent,
      {
        kind: 'card.moved',
        cardId: 'c1',
        fromColumnId: 'todo',
        toColumnId: 'ready',
        cascade: undefined,
        timestamp: 'T',
      } as unknown as BoardEvent,
      {
        kind: 'card.assigned',
        cardId: 'c1',
        projectId: 'p1',
        previousProjectId: undefined,
        timestamp: 'T',
      } as unknown as BoardEvent,
      {
        kind: 'card.unassigned',
        cardId: 'c1',
        previousProjectId: 'p1',
        previousSessionId: undefined,
        timestamp: 'T',
      } as unknown as BoardEvent,
    ]);
    for (const item of undefinedOptionals) {
      expect(deserializeEventLog({ events: [item] } as unknown as JsonValue)).toEqual([]);
    }
    const serializedOmitted = serializeEventLog(undefinedOptionals) as {
      events: Array<Record<string, unknown>>;
    };
    expect(Object.keys(serializedOmitted.events[0] ?? {})).toEqual([
      'kind',
      'cardId',
      'timestamp',
      'seq',
    ]);
    expect(Object.keys(serializedOmitted.events[1] ?? {})).toEqual([
      'kind',
      'cardId',
      'fromColumnId',
      'toColumnId',
      'timestamp',
      'seq',
    ]);
    expect(Object.keys(serializedOmitted.events[2] ?? {})).toEqual([
      'kind',
      'cardId',
      'projectId',
      'timestamp',
      'seq',
    ]);
    expect(Object.keys(serializedOmitted.events[3] ?? {})).toEqual([
      'kind',
      'cardId',
      'previousProjectId',
      'timestamp',
      'seq',
    ]);

    for (const badArray of [null, 'x', 42, {}, { events: null }, { events: 'bad' }]) {
      expect(() => serializeEventLog(badArray as unknown as readonly BoardEvent[])).toThrow(
        'Invalid event log in storage',
      );
    }
  });
});

describe('two-key saveBoard, 64 KiB guards, and rollback', () => {
  const evt = (id: string): BoardEvent => ({
    kind: 'card.created',
    cardId: id,
    columnId: 'todo',
    timestamp: '2026-12-04T00:00:00.000Z',
    seq: 1,
  });

  test('validates eventsKey and appendedEvents before .length and keeps omitted/empty single-key', async () => {
    const validBoard = boardOf(seedCard('a', 'todo'));

    for (const badKey of ['', '   ', BOARD_STORAGE_KEY, 7 as unknown as string]) {
      for (const appendedEvents of [[evt('a')], []] as const) {
        const fake = fakeHost();
        const repo = createHostBoardRepository(fake.host.storage);
        await expect(
          repo.saveBoard(BOARD_STORAGE_KEY, validBoard, { eventsKey: badKey, appendedEvents }),
        ).rejects.toThrow('Invalid event log storage key');
        expect(fake.getKeys).toEqual([]);
        expect(fake.setCalls).toBe(0);
      }
    }

    const badEvtFake = fakeHost();
    await expect(
      createHostBoardRepository(badEvtFake.host.storage).saveBoard(BOARD_STORAGE_KEY, validBoard, {
        eventsKey: EVENT_LOG_STORAGE_KEY,
        appendedEvents: [{ kind: 'bad' } as unknown as BoardEvent],
      }),
    ).rejects.toThrow('Invalid event log in storage');
    expect(badEvtFake.getKeys).toEqual([]);
    expect(badEvtFake.setCalls).toBe(0);

    // Omitted and empty appendedEvents write only BOARD_STORAGE_KEY and return undefined
    const omittedFake = fakeHost();
    expect(
      await createHostBoardRepository(omittedFake.host.storage).saveBoard(
        BOARD_STORAGE_KEY,
        validBoard,
      ),
    ).toBeUndefined();
    expect(omittedFake.getKeys).toEqual([]);
    expect(omittedFake.sets.map((s) => s.key)).toEqual([BOARD_STORAGE_KEY]);

    const emptyFake = fakeHost();
    expect(
      await createHostBoardRepository(emptyFake.host.storage).saveBoard(
        BOARD_STORAGE_KEY,
        validBoard,
        {
          eventsKey: EVENT_LOG_STORAGE_KEY,
          appendedEvents: [],
        },
      ),
    ).toBeUndefined();
    expect(emptyFake.getKeys).toEqual([]);
    expect(emptyFake.sets.map((s) => s.key)).toEqual([BOARD_STORAGE_KEY]);
  });

  test('rejects oversize board before reading eventsKey, saves over a corrupt events log, enforces combined 64 KiB boundary, and handles eventsKey write failure', async () => {
    const bigBoard = boardOf(seedCard('a', 'todo', 'x'.repeat(GUEST_STORAGE_VALUE_BYTES)));
    const bigFake = fakeHost();
    await expect(
      createHostBoardRepository(bigFake.host.storage).saveBoard(BOARD_STORAGE_KEY, bigBoard, {
        eventsKey: EVENT_LOG_STORAGE_KEY,
        appendedEvents: [evt('a')],
      }),
    ).rejects.toThrow(/^Board is too large for host storage: \d+ bytes, limit 65536$/);
    expect(bigFake.getKeys).toEqual([]);
    expect(bigFake.setCalls).toBe(0);

    const corruptFake = fakeHost(
      new Map([[EVENT_LOG_STORAGE_KEY, { events: null } as unknown as JsonValue]]),
    );
    expect(
      await createHostBoardRepository(corruptFake.host.storage).saveBoard(
        BOARD_STORAGE_KEY,
        boardOf(seedCard('a', 'todo')),
        {
          eventsKey: EVENT_LOG_STORAGE_KEY,
          appendedEvents: [evt('a')],
        },
      ),
    ).toEqual([evt('a')]);

    // Multi-byte UTF-8 boundary + prior unknown-key normalization (exact limit vs +1 byte)
    const multiPrior = {
      events: [
        {
          kind: 'card.created',
          cardId: 'prior',
          columnId: 'todo',
          timestamp: 'T0',
          seq: 1,
          extra: 'drop',
        },
      ],
    } as unknown as JsonValue;
    const prefix =
      '{"events":[{"kind":"card.created","cardId":"prior","columnId":"todo","timestamp":"T0","seq":1},{"kind":"card.created","cardId":"ю","columnId":"todo","timestamp":"';
    const suffix = '","seq":2}]}';
    const baseBytes = new TextEncoder().encode(prefix + suffix).length;
    const exactTs = 'a'.repeat(GUEST_STORAGE_VALUE_BYTES - baseBytes);
    const exactEvent: BoardEvent = {
      kind: 'card.created',
      cardId: 'ю',
      columnId: 'todo',
      timestamp: exactTs,
      seq: 2,
    };

    const exactFake = fakeHost(new Map([[EVENT_LOG_STORAGE_KEY, multiPrior]]));
    const saved = await createHostBoardRepository(exactFake.host.storage).saveBoard(
      BOARD_STORAGE_KEY,
      boardOf(seedCard('ю', 'todo')),
      { eventsKey: EVENT_LOG_STORAGE_KEY, appendedEvents: [exactEvent] },
    );
    expect(saved).toEqual([
      { kind: 'card.created', cardId: 'prior', columnId: 'todo', timestamp: 'T0', seq: 1 },
      exactEvent,
    ]);
    expect(exactFake.sets.map((s) => s.key)).toEqual([EVENT_LOG_STORAGE_KEY, BOARD_STORAGE_KEY]);

    const overEvent: BoardEvent = { ...exactEvent, timestamp: `${exactTs}b` };
    const overFake = fakeHost(new Map([[EVENT_LOG_STORAGE_KEY, multiPrior]]));
    await expect(
      createHostBoardRepository(overFake.host.storage).saveBoard(
        BOARD_STORAGE_KEY,
        boardOf(seedCard('ю', 'todo')),
        { eventsKey: EVENT_LOG_STORAGE_KEY, appendedEvents: [overEvent] },
      ),
    ).rejects.toThrow(
      `Event log is too large for host storage: ${String(GUEST_STORAGE_VALUE_BYTES + 1)} bytes, limit 65536`,
    );
    expect(overFake.setCalls).toBe(0);
    expect(overFake.store.get(EVENT_LOG_STORAGE_KEY)).toEqual(multiPrior);

    // Events write failure leaves board untouched
    const evtFail = fakeHost();
    evtFail.nextSet(() => Promise.reject(new Error('events write down')), EVENT_LOG_STORAGE_KEY);
    await expect(
      createHostBoardRepository(evtFail.host.storage).saveBoard(
        BOARD_STORAGE_KEY,
        boardOf(seedCard('a', 'todo')),
        {
          eventsKey: EVENT_LOG_STORAGE_KEY,
          appendedEvents: [evt('a')],
        },
      ),
    ).rejects.toThrow('events write down');
    expect(evtFail.store.has(BOARD_STORAGE_KEY)).toBe(false);
    expect(evtFail.store.has(EVENT_LOG_STORAGE_KEY)).toBe(false);
  });

  test('rolls back absent/present events on board failure (incl. reordered JSON keys), skips concurrent writes, and reports composite rollback errors', async () => {
    const board = boardOf(seedCard('a', 'todo'));

    // 1. Absent prior -> deletes eventsKey
    const absentFake = fakeHost();
    absentFake.nextSet(() => Promise.reject(new Error('board down')), BOARD_STORAGE_KEY);
    await expect(
      createHostBoardRepository(absentFake.host.storage).saveBoard(BOARD_STORAGE_KEY, board, {
        eventsKey: EVENT_LOG_STORAGE_KEY,
        appendedEvents: [evt('a')],
      }),
    ).rejects.toThrow('board down');
    expect(absentFake.store.has(EVENT_LOG_STORAGE_KEY)).toBe(false);
    expect(absentFake.deletes).toEqual([EVENT_LOG_STORAGE_KEY]);

    // 2. Existing prior + key-reordered readback -> restores priorEventsRaw
    const priorRaw = serializeEventLog([evt('old')]);
    const reorderedFake = fakeHost(new Map([[EVENT_LOG_STORAGE_KEY, priorRaw]]));
    const combinedReordered: JsonValue = {
      events: [
        {
          timestamp: '2026-12-04T00:00:00.000Z',
          columnId: 'todo',
          cardId: 'old',
          kind: 'card.created',
          seq: 1,
        },
        {
          timestamp: '2026-12-04T00:00:00.000Z',
          columnId: 'todo',
          cardId: 'new',
          kind: 'card.created',
          seq: 2,
        },
      ],
    };
    reorderedFake.nextGet(async () => priorRaw, EVENT_LOG_STORAGE_KEY);
    reorderedFake.nextGet(async () => combinedReordered, EVENT_LOG_STORAGE_KEY);
    reorderedFake.nextSet(() => Promise.reject(new Error('board down')), BOARD_STORAGE_KEY);
    await expect(
      createHostBoardRepository(reorderedFake.host.storage).saveBoard(BOARD_STORAGE_KEY, board, {
        eventsKey: EVENT_LOG_STORAGE_KEY,
        appendedEvents: [evt('new')],
      }),
    ).rejects.toThrow('board down');
    expect(reorderedFake.store.get(EVENT_LOG_STORAGE_KEY)).toEqual(priorRaw);
    expect(reorderedFake.deleteCalls).toBe(0);

    // 3. Concurrent write to eventsKey skips rollback and preserves concurrent payload
    const concurrentRaw = serializeEventLog([evt('concurrent')]);
    const concFake = fakeHost(new Map([[EVENT_LOG_STORAGE_KEY, priorRaw]]));
    concFake.nextSet(async () => {
      concFake.store.set(EVENT_LOG_STORAGE_KEY, concurrentRaw);
      throw new Error('board down');
    }, BOARD_STORAGE_KEY);
    await expect(
      createHostBoardRepository(concFake.host.storage).saveBoard(BOARD_STORAGE_KEY, board, {
        eventsKey: EVENT_LOG_STORAGE_KEY,
        appendedEvents: [evt('new')],
      }),
    ).rejects.toThrow('board down');
    expect(concFake.store.get(EVENT_LOG_STORAGE_KEY)).toEqual(concurrentRaw);
    expect(concFake.deleteCalls).toBe(0);

    // 4. Composite rollback errors on delete, set, and get (incl. non-Error reason)
    const delErrFake = fakeHost();
    delErrFake.nextSet(() => Promise.reject('board str fail'), BOARD_STORAGE_KEY);
    delErrFake.nextDelete(() => Promise.reject(new Error('del fail')), EVENT_LOG_STORAGE_KEY);
    await expect(
      createHostBoardRepository(delErrFake.host.storage).saveBoard(BOARD_STORAGE_KEY, board, {
        eventsKey: EVENT_LOG_STORAGE_KEY,
        appendedEvents: [evt('a')],
      }),
    ).rejects.toThrow('Board write failed: board str fail; event log rollback failed: del fail');

    const setErrFake = fakeHost(new Map([[EVENT_LOG_STORAGE_KEY, priorRaw]]));
    setErrFake.nextSet(() => Promise.reject(new Error('board err')), BOARD_STORAGE_KEY);
    setErrFake.nextSet(() => Promise.reject('restore failed'), EVENT_LOG_STORAGE_KEY);
    await expect(
      createHostBoardRepository(setErrFake.host.storage).saveBoard(BOARD_STORAGE_KEY, board, {
        eventsKey: EVENT_LOG_STORAGE_KEY,
        appendedEvents: [evt('a')],
      }),
    ).rejects.toThrow('Board write failed: board err; event log rollback failed: restore failed');

    const getErrFake = fakeHost(new Map([[EVENT_LOG_STORAGE_KEY, priorRaw]]));
    getErrFake.nextSet(() => Promise.reject(new Error('board err')), BOARD_STORAGE_KEY);
    getErrFake.nextGet(async () => priorRaw, EVENT_LOG_STORAGE_KEY);
    getErrFake.nextGet(() => Promise.reject(new Error('reread err')), EVENT_LOG_STORAGE_KEY);
    await expect(
      createHostBoardRepository(getErrFake.host.storage).saveBoard(BOARD_STORAGE_KEY, board, {
        eventsKey: EVENT_LOG_STORAGE_KEY,
        appendedEvents: [evt('a')],
      }),
    ).rejects.toThrow('Board write failed: board err; event log rollback failed: reread err');

    // Sanity check existing single-key board serialization compatibility
    expect(deserializeBoardState(serializeBoardState(board))).toEqual(board);
  });
});
