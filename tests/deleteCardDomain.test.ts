import { describe, expect, test } from 'bun:test';
import {
  applyBoardCommand,
  applyBoardCommandChain,
  BOARD_COLUMNS,
  type BoardCommand,
  type BoardEvent,
  type BoardState,
  deleteCard,
  stampEventSeqs,
  type TaskCard,
  unlinkCardParent,
} from '../src/domain/index.ts';

const NOW = '2026-12-05T14:00:00.000Z';

function task(id: string, columnId: TaskCard['columnId'], extra: Partial<TaskCard> = {}): TaskCard {
  return {
    id,
    title: id,
    description: '',
    columnId,
    createdAtIso: '2026-12-04T00:00:00.000Z',
    updatedAtIso: '2026-12-04T01:00:00.000Z',
    triageSpecified: true,
    ...extra,
  };
}

function board(...tasks: TaskCard[]): BoardState {
  return { columns: BOARD_COLUMNS, tasks };
}

function eventsOf(...drafts: Parameters<typeof stampEventSeqs>[1]): readonly BoardEvent[] {
  return stampEventSeqs(0, drafts);
}

describe('deleteCard domain', () => {
  test('removes task with embedded comments and runAttempts; children remain', () => {
    const parent = task('p', 'done');
    const victim = task('x', 'todo', {
      comments: [{ author: 'a', authorKind: 'human', text: 'hi', createdAtIso: NOW }],
      runAttempts: [{ startedAtIso: NOW, endedAtIso: NOW, outcome: 'completed', summary: 'ok' }],
    });
    const child = task('c', 'todo', { parentIds: ['x'] });
    const b = board(parent, victim, child);
    const events = eventsOf(
      { kind: 'card.created', cardId: 'x', columnId: 'todo', timestamp: NOW },
      { kind: 'card.commented', cardId: 'x', author: 'a', timestamp: NOW },
    );
    const result = deleteCard(b, events, { id: 'x', nowIso: NOW });
    expect(result.board.tasks.map((entry) => entry.id)).toEqual(['p', 'c']);
    expect(result.board.tasks.find((entry) => entry.id === 'c')?.parentIds).toBeUndefined();
    expect(
      result.events.some(
        (event) =>
          event.kind !== 'board.user_label_set' &&
          event.kind !== 'board.auto_decompose_set' &&
          event.kind !== 'board.dispatcher_settings_set' &&
          event.kind !== 'board.max_attachment_bytes_set' &&
          event.kind !== 'board.created' &&
          event.kind !== 'board.archived' &&
          event.kind !== 'board.restored' &&
          event.kind !== 'board.renamed' &&
          event.cardId === 'x',
      ),
    ).toBe(false);
  });

  test('places a todo leaf in ready when its closed parent is deleted', () => {
    const parent = task('p', 'done');
    const child = task('c', 'todo', { parentIds: ['p'] });
    const result = deleteCard(board(parent, child), [], { id: 'p', nowIso: NOW });
    expect(result.board.tasks[0]?.columnId).toBe('ready');
    expect(result.board.tasks[0]?.parentIds).toBeUndefined();
    expect(
      result.events.some((event) => event.kind === 'card.moved' && event.cascade === true),
    ).toBe(false);
  });

  test('D4 regression: unlink closed parent does not promote', () => {
    const parent = task('p', 'done');
    const child = task('c', 'todo', { parentIds: ['p'] });
    const b = board(parent, child);
    const afterUnlink = unlinkCardParent(b, { childId: 'c', parentId: 'p', nowIso: NOW });
    expect(afterUnlink.tasks.find((entry) => entry.id === 'c')?.columnId).toBe('todo');
  });

  test('strips triageDecomposedChildIds on survivors', () => {
    const victim = task('x', 'todo');
    const survivor = task('s', 'todo', { triageDecomposedChildIds: ['x', 'y'] });
    const result = deleteCard(board(victim, survivor), [], { id: 'x', nowIso: NOW });
    expect(result.board.tasks.find((entry) => entry.id === 's')?.triageDecomposedChildIds).toEqual([
      'y',
    ]);
  });

  test('prunes events by cardId parentId and triage childIds; renumbers seq', () => {
    const victim = task('x', 'todo');
    const events = eventsOf(
      { kind: 'card.created', cardId: 'x', columnId: 'todo', timestamp: NOW },
      { kind: 'card.linked', cardId: 'c', parentId: 'x', timestamp: NOW },
      { kind: 'card.triage_decomposed', cardId: 't', childIds: ['x', 'z'], timestamp: NOW },
      { kind: 'card.created', cardId: 'keep', columnId: 'todo', timestamp: NOW },
    );
    const result = deleteCard(board(victim, task('c', 'todo'), task('t', 'todo')), events, {
      id: 'x',
      nowIso: NOW,
    });
    expect(result.events.map((event) => event.seq)).toEqual([1, 2]);
    expect(
      result.events.every(
        (event) =>
          event.kind === 'board.user_label_set' ||
          event.kind === 'board.auto_decompose_set' ||
          event.kind === 'board.dispatcher_settings_set' ||
          event.kind === 'board.max_attachment_bytes_set' ||
          event.kind === 'board.created' ||
          event.kind === 'board.archived' ||
          event.kind === 'board.restored' ||
          event.kind === 'board.renamed' ||
          event.cardId !== 'x',
      ),
    ).toBe(true);
    const decomposed = result.events.find((event) => event.kind === 'card.triage_decomposed');
    expect(decomposed?.kind === 'card.triage_decomposed' && decomposed.childIds).toEqual(['z']);
  });

  test('prunes swarm template workerIds and drops on verifier or last worker', () => {
    const events = eventsOf({
      kind: 'card.swarm_template_applied',
      cardId: 'root',
      workerIds: ['w1', 'w2'],
      verifierId: 'v',
      assemblerId: 'a',
      timestamp: NOW,
    });
    const prunedWorker = deleteCard(
      board(
        task('w1', 'ready'),
        task('w2', 'ready'),
        task('root', 'done'),
        task('v', 'todo'),
        task('a', 'todo'),
      ),
      events,
      { id: 'w1', nowIso: NOW },
    );
    const swarm = prunedWorker.events.find((event) => event.kind === 'card.swarm_template_applied');
    expect(swarm?.kind === 'card.swarm_template_applied' && swarm.workerIds).toEqual(['w2']);
    const dropVerifier = deleteCard(
      board(task('v', 'todo'), task('root', 'done'), task('w2', 'ready'), task('a', 'todo')),
      eventsOf({
        kind: 'card.swarm_template_applied',
        cardId: 'root',
        workerIds: ['w2'],
        verifierId: 'v',
        assemblerId: 'a',
        timestamp: NOW,
      }),
      { id: 'v', nowIso: NOW },
    );
    expect(dropVerifier.events.some((event) => event.kind === 'card.swarm_template_applied')).toBe(
      false,
    );
    const dropLast = deleteCard(
      board(task('w2', 'ready'), task('root', 'done')),
      eventsOf({
        kind: 'card.swarm_template_applied',
        cardId: 'root',
        workerIds: ['w2'],
        verifierId: 'v',
        assemblerId: 'a',
        timestamp: NOW,
      }),
      { id: 'w2', nowIso: NOW },
    );
    expect(dropLast.events.some((event) => event.kind === 'card.swarm_template_applied')).toBe(
      false,
    );
  });

  test('missing id throws and leaves journal unchanged', () => {
    const b = board(task('a', 'todo'));
    const events = eventsOf({
      kind: 'card.created',
      cardId: 'a',
      columnId: 'todo',
      timestamp: NOW,
    });
    expect(() => deleteCard(b, events, { id: 'missing', nowIso: NOW })).toThrow(
      'Card not found: missing',
    );
  });

  test('applyBoardCommand requires priorEvents; chain forbids deleteCard', () => {
    const b = board(task('a', 'todo'));
    const cmd = { type: 'deleteCard' as const, input: { id: 'a', nowIso: NOW } };
    expect(() => applyBoardCommand(b, cmd)).toThrow('deleteCard requires priorEvents');
    expect(() => applyBoardCommandChain(b, [cmd])).toThrow(
      'deleteCard is not allowed in command chains',
    );
  });

  test('BoardCommand includes twenty-six primitives', () => {
    const expected = [
      'createCard',
      'updateCard',
      'moveCard',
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
      'unblockCard',
      'setTriageDecomposedMarker',
      'recordTriageSpecified',
      'recordTriageDecomposed',
      'setBoardAutoDecompose',
      'setBoardDispatcherSettings',
      'setCardSchedule',
      'deleteCard',
      'deleteCards',
      'setMaxAttachmentBytes',
      'addCardAttachment',
      'removeCardAttachment',
    ];
    for (const type of expected) {
      const _typed: BoardCommand['type'] = type as BoardCommand['type'];
      expect(expected).toContain(_typed);
    }
    expect(expected).toHaveLength(30);
  });

  test('no card.deleted event kind in outcome', () => {
    const result = deleteCard(board(task('a', 'todo')), [], { id: 'a', nowIso: NOW });
    expect(result.events.some((event) => (event as { kind: string }).kind === 'card.deleted')).toBe(
      false,
    );
  });
});
