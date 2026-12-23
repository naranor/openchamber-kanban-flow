import { describe, expect, test } from 'bun:test';
import {
  addAgentComment,
  applyBoardCommand,
  blockCard,
  BLOCK_TYPE_CANNOT_RESOLVE,
  BOARD_COLUMNS,
  type BoardState,
  DECISION_REQUIRED,
  moveCard,
  requestTriage,
  resolveBlockedCard,
  type TaskCard,
  unblockCard,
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

describe('blockCard validation', () => {
  test('validation order and exact errors', () => {
    const b = board(task('a', 'todo'));
    expect(() => blockCard(b, { id: 'x', reason: 'r', nowIso: NOW })).toThrow('Card not found: x');
    expect(() => blockCard(b, { id: 'a', reason: '   ', nowIso: NOW })).toThrow(
      'Block reason is required',
    );
    expect(() =>
      blockCard(b, { id: 'a', reason: 'r', nowIso: NOW, blockType: 'nope' as 'needs_input' }),
    ).toThrow('Invalid block type');
    expect(() =>
      blockCard(board(task('a', 'blocked')), { id: 'a', reason: 'r', nowIso: NOW }),
    ).toThrow('Card is already blocked');
    expect(() =>
      blockCard(board(task('a', 'done')), { id: 'a', reason: 'r', nowIso: NOW }),
    ).toThrow('Card cannot be blocked from Done or Archived');
  });
});

describe('blockCard typed paths', () => {
  test('omit blockType uses needs_input and lands in blocked with count 1', () => {
    const result = applyBoardCommand(board(task('a', 'running')), {
      type: 'blockCard',
      input: { id: 'a', reason: 'Need creds', nowIso: NOW },
    });
    expect(result.board.tasks[0]).toMatchObject({
      columnId: 'blocked',
      blockType: 'needs_input',
      blockReason: 'Need creds',
      blockRetryCount: 1,
    });
    expect(result.events.map((e) => e.kind)).toEqual(['card.blocked', 'card.moved']);
  });

  test('same reason after unblock stays blocked and increments the count; spaced reasons differ', () => {
    let state = board(task('a', 'todo', { blockReason: 'wait', blockRetryCount: 1 }));
    let r = applyBoardCommand(state, {
      type: 'blockCard',
      input: { id: 'a', reason: 'wait', nowIso: NOW },
    });
    expect(r.board.tasks[0]).toMatchObject({
      columnId: 'blocked',
      blockType: 'needs_input',
      blockReason: 'wait',
      blockRetryCount: 2,
    });
    expect(r.events.some((e) => e.kind === 'card.blocked' && e.destination === 'blocked')).toBe(
      true,
    );

    state = board(task('a', 'todo', { blockReason: 'wait', blockRetryCount: 1 }));
    r = applyBoardCommand(state, {
      type: 'blockCard',
      input: { id: 'a', reason: ' wait ', nowIso: NOW },
    });
    expect(r.board.tasks[0]?.columnId).toBe('blocked');
    expect(r.board.tasks[0]?.blockReason).toBe(' wait ');
    expect(r.board.tasks[0]?.blockRetryCount).toBe(2);
  });

  test('different reason after memory stays blocked and increments the count', () => {
    const r = applyBoardCommand(
      board(task('a', 'ready', { blockReason: 'old', blockRetryCount: 2 })),
      { type: 'blockCard', input: { id: 'a', reason: 'new', nowIso: NOW } },
    );
    expect(r.board.tasks[0]).toMatchObject({
      columnId: 'blocked',
      blockReason: 'new',
      blockRetryCount: 3,
    });
  });

  test('dependency with open parent still lands in blocked', () => {
    const r = applyBoardCommand(
      board(task('p', 'todo'), task('a', 'running', { parentIds: ['p'] })),
      {
        type: 'blockCard',
        input: { id: 'a', reason: 'dep', nowIso: NOW, blockType: 'dependency' },
      },
    );
    expect(r.board.tasks[1]?.columnId).toBe('blocked');
    expect(r.board.tasks[1]?.blockType).toBe('dependency');
    expect(r.events.map((e) => e.kind)).toContain('card.blocked');
  });

  test('typed block from running sets attempt summary', () => {
    const r = applyBoardCommand(
      board(
        task('a', 'running', {
          runAttempts: [{ startedAtIso: 'T0', sessionId: 's' }],
        }),
      ),
      { type: 'blockCard', input: { id: 'a', reason: 'Need creds', nowIso: NOW } },
    );
    expect(r.board.tasks[0]?.runAttempts?.[0]).toMatchObject({
      outcome: 'blocked',
      summary: 'Need creds',
    });
    expect(r.events.map((e) => e.kind)).toEqual(['card.run_ended', 'card.blocked', 'card.moved']);
  });
});

describe('unblockCard', () => {
  test('omits dispatchFailureCount when leaving blocked', () => {
    const next = unblockCard(
      board(
        task('a', 'blocked', {
          blockType: 'needs_input',
          blockReason: 'start failed',
          blockRetryCount: 1,
          dispatchFailureCount: 2,
        }),
      ),
      { id: 'a', nowIso: NOW },
    );
    expect(next.tasks[0]?.columnId).toBe('triage');
    expect(next.tasks[0]?.dispatchFailureCount).toBeUndefined();
    expect(next.tasks[0]?.blockRetryCount).toBe(1);
  });

  test('requires blocked column', () => {
    expect(() => unblockCard(board(task('a', 'todo')), { id: 'a', nowIso: NOW })).toThrow(
      'Card must be in Blocked to unblock',
    );
  });

  test('keeps reason and count; unblock lands in triage', () => {
    const r = applyBoardCommand(
      board(
        task('a', 'blocked', {
          blockType: 'needs_input',
          blockReason: 'r',
          blockRetryCount: 1,
          blockedFromReview: true,
        }),
      ),
      { type: 'unblockCard', input: { id: 'a', nowIso: NOW } },
    );
    expect(r.board.tasks[0]).toMatchObject({
      columnId: 'triage',
      blockReason: 'r',
      blockRetryCount: 1,
    });
    expect(r.board.tasks[0]).not.toHaveProperty('blockType');
    expect(r.events.map((e) => e.kind)).toEqual(['card.unblocked', 'card.moved']);
  });

  test('unmarked blocked card lands in triage', () => {
    const source = board(task('a', 'blocked', { blockReason: 'wait' }));
    const { triageSpecified: _marker, ...unmarked } = source.tasks[0] as TaskCard;
    const next = unblockCard(board(unmarked), { id: 'a', nowIso: NOW });
    expect(next.tasks[0]?.columnId).toBe('triage');
  });

  test('blocked card with an open child lands in triage', () => {
    const next = unblockCard(
      board(
        task('child', 'todo', { parentIds: ['a'] }),
        task('a', 'blocked', { blockReason: 'wait' }),
      ),
      { id: 'a', nowIso: NOW },
    );
    expect(next.tasks.find((card) => card.id === 'a')?.columnId).toBe('triage');
  });

  test('blocked from review with open parent lands in triage', () => {
    const r = applyBoardCommand(
      board(
        task('p', 'todo'),
        task('a', 'blocked', {
          blockType: 'needs_input',
          blockReason: 'r',
          blockRetryCount: 1,
          blockedFromReview: true,
          parentIds: ['p'],
        }),
      ),
      { type: 'unblockCard', input: { id: 'a', nowIso: NOW } },
    );
    expect(r.board.tasks[1]?.columnId).toBe('triage');
  });
});

describe('complete and raw move parity', () => {
  test('completeCard clears block fields from blocked', () => {
    const r = applyBoardCommand(
      board(
        task('a', 'blocked', {
          blockType: 'capability',
          blockReason: 'r',
          blockRetryCount: 1,
        }),
      ),
      { type: 'completeCard', input: { id: 'a', summary: 'done', nowIso: NOW } },
    );
    const card = r.board.tasks[0];
    expect(card?.columnId).toBe('done');
    expect(card).not.toHaveProperty('blockReason');
    expect(card).not.toHaveProperty('blockRetryCount');
  });

  test('raw move out of blocked keeps memory without card.unblocked', () => {
    const before = board(
      task('a', 'blocked', {
        blockType: 'needs_input',
        blockReason: 'r',
        blockRetryCount: 1,
      }),
    );
    const r = applyBoardCommand(before, {
      type: 'moveCard',
      input: { id: 'a', columnId: 'triage', nowIso: NOW },
    });
    expect(r.board.tasks[0]).toMatchObject({
      columnId: 'triage',
      blockReason: 'r',
      blockRetryCount: 1,
    });
    expect(r.board.tasks[0]).not.toHaveProperty('blockType');
    expect(r.events.map((e) => e.kind)).toEqual(['card.moved']);
  });

  test('resolve clears a needs_input card onto triage without a session', () => {
    const blocked = task('a', 'blocked', {
      blockType: 'needs_input',
      blockReason: 'Need a decision',
      assigneeSessionId: 'sess',
      assigneeProjectId: 'old',
    });
    const next = resolveBlockedCard(board(blocked), {
      id: 'a',
      decision: 'Use the cache',
      assigneeProjectId: 'proj',
      nowIso: NOW,
    });
    expect(next.tasks[0]).toMatchObject({
      columnId: 'triage',
      assigneeProjectId: 'proj',
    });
    expect(next.tasks[0]).not.toHaveProperty('assigneeSessionId');
    expect(next.tasks[0]?.comments?.[0]).toMatchObject({
      author: 'orchestrator',
      authorKind: 'agent',
      text: 'Use the cache',
    });
    expect(() =>
      resolveBlockedCard(board(task('a', 'blocked', { blockType: 'capability' })), {
        id: 'a',
        decision: 'no',
        nowIso: NOW,
      }),
    ).toThrow(BLOCK_TYPE_CANNOT_RESOLVE);
    expect(() =>
      resolveBlockedCard(board(task('a', 'blocked', { blockType: 'dependency' })), {
        id: 'a',
        decision: '   ',
        nowIso: NOW,
      }),
    ).toThrow(DECISION_REQUIRED);
  });

  test('comment does not change a block and triage restatement keeps the occurrence', () => {
    const blocked = blockCard(board(task('a', 'ready')), {
      id: 'a',
      reason: 'inputs missing',
      nowIso: NOW,
    });
    const occurrence = blocked.tasks[0]?.blockOccurrenceId;
    expect(occurrence).toBeDefined();
    const commented = addAgentComment(blocked, {
      id: 'a',
      author: 'orchestrator',
      text: 'still missing',
      nowIso: NOW,
    });
    expect(commented.tasks[0]?.columnId).toBe('blocked');
    expect(commented.tasks[0]?.blockOccurrenceId).toBe(occurrence);
    const triaged = requestTriage(commented, {
      id: 'a',
      reason: 'recover',
      nowIso: NOW,
    });
    expect(triaged.tasks[0]?.columnId).toBe('triage');
    expect(triaged.tasks[0]?.blockReason).toBe('inputs missing');
    expect(triaged.tasks[0]?.blockOccurrenceId).toBe(occurrence);
    const restated = blockCard(triaged, {
      id: 'a',
      reason: 'inputs missing',
      nowIso: NOW,
    });
    expect(restated.tasks[0]?.columnId).toBe('blocked');
    expect(restated.tasks[0]?.blockOccurrenceId).toBe(occurrence);
    expect(restated.tasks[0]?.blockRetryCount).toBe(2);
  });

  test('a later same-reason block after unblock keeps the triage occurrence', () => {
    const blocked = blockCard(board(task('a', 'ready')), {
      id: 'a',
      reason: 'inputs missing',
      nowIso: NOW,
    });
    const first = blocked.tasks[0]?.blockOccurrenceId;
    const unblocked = unblockCard(blocked, { id: 'a', nowIso: NOW });
    expect(unblocked.tasks[0]?.columnId).toBe('triage');
    const again = blockCard(unblocked, {
      id: 'a',
      reason: 'inputs missing',
      nowIso: '2026-12-05T15:00:00.000Z',
    });
    expect(again.tasks[0]?.columnId).toBe('blocked');
    expect(again.tasks[0]?.blockOccurrenceId).toBe(first);
  });

  test('raw move to blocked does not set retry fields', () => {
    const next = moveCard(board(task('a', 'running')), {
      id: 'a',
      columnId: 'blocked',
      nowIso: NOW,
    });
    expect(next.tasks[0]).not.toHaveProperty('blockReason');
    expect(next.tasks[0]).not.toHaveProperty('blockRetryCount');
  });
});
