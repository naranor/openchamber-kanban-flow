import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  applyBoardCommand,
  applyBoardCommandChain,
  createEmptyBoard,
  eventsForCard,
  formatPriority,
  stampEventSeqs,
  type BoardCommand,
} from '../src/domain/index.ts';
import {
  deserializeBoardState,
  deserializeEventLog,
  serializeBoardState,
  serializeEventLog,
} from '../src/store/index.ts';
import { seedCard } from './support/host.ts';

const NOW = '2026-12-05T12:00:00.000Z';

function triageBoard(cardId = 't1') {
  return {
    ...createEmptyBoard(),
    tasks: [
      {
        ...seedCard(cardId, 'triage', 'Triage card'),
        description: 'Body',
        priority: 2,
      },
    ],
  };
}

describe('triage domain', () => {
  test('applyBoardCommandChain rejects empty command list', () => {
    expect(() => applyBoardCommandChain(createEmptyBoard(), [], 0)).toThrow(
      'Command chain is empty',
    );
  });

  test('applyBoardCommandChain stamps contiguous seq across commands', () => {
    const board = triageBoard();
    const result = applyBoardCommandChain(
      board,
      [
        {
          type: 'updateCard',
          input: {
            id: 't1',
            title: 'New',
            description: 'd',
            priorityText: formatPriority(2),
            nowIso: NOW,
          },
        },
        { type: 'recordTriageSpecified', input: { id: 't1', nowIso: NOW } },
        { type: 'leaveTriageToTodo', input: { id: 't1', nowIso: NOW } },
      ],
      4,
    );
    expect(result.events.map((event) => event.seq)).toEqual([5, 6, 7]);
    expect(result.board.tasks[0]?.columnId).toBe('ready');
  });

  test('setTriageDecomposedMarker sets marker without events', () => {
    const board = triageBoard();
    const result = applyBoardCommand(board, {
      type: 'setTriageDecomposedMarker',
      input: { id: 't1', childIds: ['c1', 'c2'], nowIso: NOW },
    });
    expect(result.events).toEqual([]);
    expect(result.board.tasks[0]?.triageDecomposedChildIds).toEqual(['c1', 'c2']);
  });

  test('updateCard preserves triageDecomposedChildIds', () => {
    const marked = applyBoardCommand(triageBoard(), {
      type: 'setTriageDecomposedMarker',
      input: { id: 't1', childIds: ['c1'], nowIso: NOW },
    }).board;
    const board = applyBoardCommand(marked, {
      type: 'updateCard',
      input: {
        id: 't1',
        title: 'Renamed',
        description: '',
        priorityText: formatPriority(2),
        nowIso: NOW,
      },
    }).board;
    expect(board.tasks[0]?.triageDecomposedChildIds).toEqual(['c1']);
  });

  test('recordTriageSpecified and recordTriageDecomposed append triage events only', () => {
    const board = triageBoard();
    const specified = applyBoardCommand(board, {
      type: 'recordTriageSpecified',
      input: { id: 't1', nowIso: NOW },
    });
    expect(specified.board.tasks[0]?.columnId).toBe('triage');
    expect(specified.board.tasks[0]?.triageSpecified).toBe(true);
    expect(specified.board.tasks[0]?.updatedAtIso).toBe(NOW);
    expect(specified.events).toEqual([
      { kind: 'card.triage_specified', cardId: 't1', timestamp: NOW, seq: 1 },
    ]);
    const decomposed = applyBoardCommand(board, {
      type: 'recordTriageDecomposed',
      input: { id: 't1', childIds: ['a', 'b'], nowIso: NOW },
    });
    expect(decomposed.events[0]).toEqual({
      kind: 'card.triage_decomposed',
      cardId: 't1',
      childIds: ['a', 'b'],
      timestamp: NOW,
      seq: 1,
    });
  });

  test('setBoardAutoDecompose toggles autoDecompose and emits board event', () => {
    let board = createEmptyBoard();
    const on = applyBoardCommand(board, {
      type: 'setBoardAutoDecompose',
      input: { enabled: true, nowIso: NOW },
    });
    expect(on.board.autoDecompose).toBe(true);
    expect(on.events[0]?.kind).toBe('board.auto_decompose_set');
    board = on.board;
    const off = applyBoardCommand(board, {
      type: 'setBoardAutoDecompose',
      input: { enabled: false, nowIso: NOW },
    });
    expect(off.board.autoDecompose).toBeUndefined();
  });

  test('deserialize rejects autoDecompose false and empty triage marker', () => {
    expect(() =>
      deserializeBoardState({
        tasks: [],
        autoDecompose: false,
      } as never),
    ).toThrow('Invalid board payload in storage');
    expect(() =>
      deserializeBoardState({
        tasks: [
          {
            id: 'a',
            title: 'A',
            description: '',
            columnId: 'todo',
            createdAtIso: NOW,
            updatedAtIso: NOW,
            triageDecomposedChildIds: [],
          },
        ],
      } as never),
    ).toThrow('Invalid task record: malformed fields');
  });

  test('serialize round-trips autoDecompose and triageDecomposedChildIds', () => {
    const board = {
      ...createEmptyBoard(),
      autoDecompose: true as const,
      tasks: [
        {
          ...seedCard('p', 'todo', 'P'),
          triageDecomposedChildIds: ['c1', 'c2'] as const,
        },
      ],
    };
    const round = deserializeBoardState(serializeBoardState(board));
    expect(round.autoDecompose).toBe(true);
    expect(round.tasks[0]?.triageDecomposedChildIds).toEqual(['c1', 'c2']);
  });

  test('eventsForCard includes triage card events and excludes board.auto_decompose_set', () => {
    const journal = stampEventSeqs(0, [
      { kind: 'board.auto_decompose_set', enabled: true, timestamp: NOW },
      { kind: 'card.triage_specified', cardId: 't1', timestamp: NOW },
      { kind: 'card.triage_decomposed', cardId: 't1', childIds: ['c1'], timestamp: NOW },
    ]);
    const cardEvents = eventsForCard(journal, 't1');
    expect(cardEvents.map((event) => event.kind)).toEqual([
      'card.triage_specified',
      'card.triage_decomposed',
    ]);
  });

  test('applyBoardCommand dispatches exactly forty-five primitive commands', () => {
    const src = readFileSync('src/domain/events.ts', 'utf8');
    const block = src.slice(
      src.indexOf('switch (command.type)'),
      src.indexOf('export function eventsForCard'),
    );
    const cases = [...block.matchAll(/case '([^']+)':/g)].map((match) => match[1]);
    expect(new Set(cases).size).toBe(45);
    const expected = [
      'createCard',
      'updateCard',
      'moveCard',
      'leaveTriageToTodo',
      'addComment',
      'addAgentComment',
      'setUserLabel',
      'setCardAssignee',
      'clearCardAssignee',
      'startCardSession',
      'linkCardParent',
      'unlinkCardParent',
      'setBoardFilters',
      'completeCard',
      'requestReview',
      'approveReview',
      'rejectReview',
      'heartbeatCard',
      'blockCard',
      'requestTriage',
      'unblockCard',
      'resolveBlockedCard',
      'setTriageDecomposedMarker',
      'recordTriageSpecified',
      'recordTriageDecomposed',
      'setBoardAutoDecompose',
      'setBoardDispatcherSettings',
      'applyAutonomyProfile',
      'setCardSchedule',
      'deleteCard',
      'deleteCards',
      'recordGoalJudgePending',
      'clearGoalJudgePending',
      'applyGoalJudge',
      'retryGoalContinue',
      'recordSwarmTemplateApplied',
      'recordPrCompletionRejected',
      'blockAwaitingInput',
      'resumeBlockedSession',
      'applyGraphRepair',
    ];
    for (const type of expected) {
      const _typed: BoardCommand['type'] = type as BoardCommand['type'];
      expect(cases).toContain(_typed);
    }
  });

  test('triage events round-trip through event log serde', () => {
    const encoded = serializeEventLog([
      { kind: 'card.triage_specified', cardId: 'a', timestamp: NOW },
      {
        kind: 'card.triage_decomposed',
        cardId: 'a',
        childIds: ['c1'],
        timestamp: NOW,
      },
      { kind: 'board.auto_decompose_set', enabled: false, timestamp: NOW },
    ]);
    const parsed = deserializeEventLog(encoded);
    expect(parsed.map((event) => event.kind)).toEqual([
      'card.triage_specified',
      'card.triage_decomposed',
      'board.auto_decompose_set',
    ]);
  });
});
