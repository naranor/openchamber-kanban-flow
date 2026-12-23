import { describe, expect, test } from 'bun:test';
import {
  buildTriageAgentPrompt,
  deleteCard,
  listTriageClaimCandidates,
  type BoardCatalog,
  type BoardState,
} from '../src/domain/index.ts';
import {
  deserializeBoardCatalog,
  deserializeBoardState,
  serializeBoardCatalog,
  serializeBoardState,
} from '../src/store/index.ts';
import { boardOf, NOW_ISO, seedCard } from './support/host.ts';
import {
  markedReturningReport,
  RECOVERY_PRODUCER_IDS,
  reversedReport,
} from './support/recovery.ts';

describe('recovery fixtures', () => {
  test('reversed report keeps original ids and reversed links', () => {
    const state = reversedReport();
    expect(state.tasks.map((task) => task.id).sort()).toEqual(
      ['p1', 'p2', 'p3', 'p4', 'p5', 'report'].sort(),
    );
    expect(state.tasks.find((task) => task.id === 'report')?.parentIds).toEqual([
      ...RECOVERY_PRODUCER_IDS,
    ]);
    for (const id of RECOVERY_PRODUCER_IDS) {
      expect(state.tasks.find((task) => task.id === id)?.parentIds).toBeUndefined();
    }
  });

  test('a returning marked card is excluded from triage claims today', () => {
    const state = markedReturningReport();
    expect(listTriageClaimCandidates(state).map((card) => card.id)).toContain('report');
    const prompt = buildTriageAgentPrompt(
      state.tasks.find((task) => task.id === 'report') ?? seedCard('report', 'triage'),
      'default',
    );
    expect(prompt).toContain('kanban_show');
    expect(prompt).toContain('Creating subtasks is optional');
  });
});

describe('recovery persistence', () => {
  test('old documents round-trip without manufactured recovery state', () => {
    const state = reversedReport();
    const restored = deserializeBoardState(serializeBoardState(state));
    expect(restored.repairReceipts).toBeUndefined();
    expect('repairReceipts' in restored).toBe(false);
    for (const task of restored.tasks) {
      expect(task.blockOccurrenceId).toBeUndefined();
      expect(task.triageClaimId).toBeUndefined();
      expect(task.triageClaimDisposition).toBeUndefined();
    }
  });

  test('round-trips occurrence, claim, receipt and prior evidence', () => {
    const base = markedReturningReport();
    const report = base.tasks.find((task) => task.id === 'report');
    if (report === undefined) {
      throw new Error('missing report');
    }
    const state: BoardState = {
      ...base,
      tasks: base.tasks.map((task) =>
        task.id === 'report'
          ? {
              ...task,
              blockOccurrenceId: 'occ-1',
              triageClaimId: 'claim-1',
              triageClaimDisposition: 'settled',
            }
          : task,
      ),
      repairReceipts: [
        {
          boardSlug: 'default',
          cardId: 'report',
          claimId: 'claim-1',
          operationId: 'op-1',
          callerSessionId: 'session-1',
          createdIds: [],
          observed: [
            {
              cardId: 'report',
              columnId: 'triage',
              parentIds: [...RECOVERY_PRODUCER_IDS],
            },
          ],
          acceptedInput: '{"kind":"repair"}',
        },
      ],
    };
    const restored = deserializeBoardState(serializeBoardState(state));
    expect(restored.tasks.find((task) => task.id === 'report')?.blockOccurrenceId).toBe('occ-1');
    expect(restored.repairReceipts?.[0]?.operationId).toBe('op-1');
    expect(restored.repairReceipts?.[0]?.observed[0]?.parentIds).toEqual([
      ...RECOVERY_PRODUCER_IDS,
    ]);
  });

  test('rejects duplicate receipts and dangling active references', () => {
    const state = reversedReport();
    const receipt = {
      boardSlug: 'default',
      cardId: 'report',
      claimId: 'claim-1',
      operationId: 'op-1',
      callerSessionId: 'session-1',
      createdIds: [],
      observed: [{ cardId: 'report', columnId: 'triage', parentIds: [...RECOVERY_PRODUCER_IDS] }],
      acceptedInput: '{"kind":"repair"}',
    };
    expect(() =>
      serializeBoardState({
        ...state,
        repairReceipts: [receipt, { ...receipt }],
      }),
    ).toThrow('Invalid board payload in storage');
    expect(() =>
      serializeBoardState({
        ...state,
        repairReceipts: [{ ...receipt, cardId: 'missing' }],
      }),
    ).toThrow('Invalid board payload in storage');
  });

  test('unrelated deletion keeps receipt identity and remaps delivered seqs', () => {
    const state: BoardState = {
      ...boardOf(
        seedCard('report', 'blocked', 'Assemble report', undefined, 'project'),
        seedCard('noise', 'todo', 'noise'),
      ),
      originDeliveredSeqs: [2],
      repairReceipts: [
        {
          boardSlug: 'default',
          cardId: 'report',
          claimId: 'claim-1',
          operationId: 'op-1',
          callerSessionId: 'session-1',
          createdIds: [],
          observed: [{ cardId: 'report', columnId: 'blocked', parentIds: [] }],
          acceptedInput: '{"kind":"repair"}',
        },
      ],
      tasks: [
        {
          ...seedCard('report', 'blocked', 'Assemble report', undefined, 'project'),
          blockOccurrenceId: 'occ-1',
          blockReason: 'missing',
          blockRetryCount: 1,
          blockType: 'needs_input',
        },
        seedCard('noise', 'todo', 'noise'),
      ],
    };
    const events = [
      {
        kind: 'card.created' as const,
        cardId: 'noise',
        columnId: 'todo' as const,
        timestamp: NOW_ISO,
        seq: 1,
      },
      {
        kind: 'card.blocked' as const,
        cardId: 'report',
        blockType: 'needs_input' as const,
        reason: 'missing',
        destination: 'blocked' as const,
        timestamp: NOW_ISO,
        seq: 2,
      },
    ];
    const deleted = deleteCard(state, events, { id: 'noise', nowIso: NOW_ISO });
    expect(deleted.events).toHaveLength(1);
    expect(deleted.events[0]?.seq).toBe(1);
    expect(deleted.board.originDeliveredSeqs).toEqual([1]);
    expect(deleted.board.repairReceipts?.[0]?.operationId).toBe('op-1');
    expect(deleted.board.tasks.find((task) => task.id === 'report')?.blockOccurrenceId).toBe(
      'occ-1',
    );
    const catalog: BoardCatalog = {
      boards: [
        {
          slug: 'default',
          name: 'Default',
          description: '',
          board: deleted.board,
          events: deleted.events,
        },
      ],
    };
    const reloaded = deserializeBoardCatalog(serializeBoardCatalog(catalog));
    expect(reloaded.boards[0]?.board.repairReceipts?.[0]?.operationId).toBe('op-1');
    expect(reloaded.boards[0]?.board.originDeliveredSeqs).toEqual([1]);
  });
});
