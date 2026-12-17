import { describe, expect, test } from 'bun:test';
import {
  applyBoardCommand,
  BOARD_COLUMNS,
  CARD_UPDATED_FIELDS,
  type BoardState,
  type ColumnId,
  createCard,
  createEmptyBoard,
  linkCardParent,
  moveCard,
  type TaskCard,
  updateCard,
} from '../src/domain/index.ts';

const NOW = '2026-12-05T12:00:00.000Z';
const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);

function seed(id: string, columnId: ColumnId, extra: Partial<TaskCard> = {}): TaskCard {
  return {
    id,
    title: id,
    description: 'Reach the goal.',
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

function runningGoal(extra: Partial<TaskCard> = {}): TaskCard {
  return seed('a', 'running', {
    assigneeProjectId: 'project',
    assigneeSessionId: 'session',
    goal: true,
    goalMoveLimit: 3,
    ...extra,
  });
}

function applyGoal(
  current: BoardState,
  verdict: 'match' | 'continue' | 'unreachable',
  replyHash: string,
  reason = 'The worker made progress.',
) {
  return applyBoardCommand(current, {
    type: 'applyGoalJudge',
    input: {
      cardId: 'a',
      verdict,
      reason,
      replyText: 'worker reply',
      replyHash,
      nowIso: NOW,
    },
  });
}

describe('goal loop domain fields', () => {
  test('CARD_UPDATED_FIELDS places goal fields after pin fields', () => {
    expect(CARD_UPDATED_FIELDS).toEqual([
      'title',
      'description',
      'priority',
      'tenant',
      'skills',
      'model',
      'modelProvider',
      'goal',
      'goalMoveLimit',
      'prCompletionContract',
    ]);
  });

  test('createCard stores explicit goal fields and omits absent fields', () => {
    const goalBoard = createCard(createEmptyBoard(), {
      id: 'goal',
      title: 'Goal',
      columnId: 'todo',
      nowIso: NOW,
      tenant: 'acme',
      skills: ['skill'],
      model: 'model',
      modelProvider: 'provider',
      goal: true,
      goalMoveLimit: 3,
    });
    const plainBoard = createCard(createEmptyBoard(), {
      id: 'plain',
      title: 'Plain',
      columnId: 'todo',
      nowIso: NOW,
    });

    expect(Object.keys(goalBoard.tasks[0] ?? {})).toEqual([
      'id',
      'title',
      'description',
      'columnId',
      'createdAtIso',
      'updatedAtIso',
      'tenant',
      'skills',
      'model',
      'modelProvider',
      'goal',
      'goalMoveLimit',
    ]);
    expect(goalBoard.tasks[0]).toMatchObject({
      goal: true,
      goalMoveLimit: 3,
      tenant: 'acme',
      skills: ['skill'],
      model: 'model',
      modelProvider: 'provider',
    });
    expect(plainBoard.tasks[0]).not.toHaveProperty('goal');
    expect(plainBoard.tasks[0]).not.toHaveProperty('goalMoveLimit');
  });

  test('createCard does not inherit goal fields from parents', () => {
    const parent = seed('parent', 'done', { goal: true, goalMoveLimit: 2 });
    const next = createCard(board(parent), {
      id: 'child',
      title: 'Child',
      columnId: 'todo',
      nowIso: NOW,
      parentIds: ['parent'],
    });

    expect(next.tasks[0]).not.toHaveProperty('goal');
    expect(next.tasks[0]).not.toHaveProperty('goalMoveLimit');
  });

  test('goal move limit requires a goal', () => {
    expect(() =>
      updateCard(board(seed('a', 'todo')), {
        id: 'a',
        title: 'a',
        description: '',
        priorityText: '',
        nowIso: NOW,
        goalMoveLimit: 2,
      }),
    ).toThrow('Goal move limit requires goal');
  });

  test('goal move limit must be a positive integer', () => {
    for (const goalMoveLimit of [0, -1, 1.5]) {
      expect(() =>
        updateCard(board(seed('a', 'todo', { goal: true })), {
          id: 'a',
          title: 'a',
          description: '',
          priorityText: '',
          nowIso: NOW,
          goalMoveLimit,
        }),
      ).toThrow('Goal move limit must be an integer >= 1');
    }
  });

  test('clear goal omits every goal field and preserves tenant and pin', () => {
    const current = board(
      seed('a', 'todo', {
        tenant: 'acme',
        skills: ['skill'],
        model: 'model',
        modelProvider: 'provider',
        goal: true,
        goalMoveLimit: 3,
        goalMoveCount: 2,
        goalJudgeStatus: 'pending',
        goalLastJudgedReplyHash: HASH_A,
        goalContinueFailedReplyHash: HASH_B,
      }),
    );
    const next = updateCard(current, {
      id: 'a',
      title: 'a',
      description: '',
      priorityText: '',
      nowIso: NOW,
      goal: null,
    });

    expect(next.tasks[0]).toMatchObject({
      tenant: 'acme',
      skills: ['skill'],
      model: 'model',
      modelProvider: 'provider',
    });
    for (const key of [
      'goal',
      'goalMoveLimit',
      'goalMoveCount',
      'goalJudgeStatus',
      'goalLastJudgedReplyHash',
      'goalContinueFailedReplyHash',
    ]) {
      expect(next.tasks[0]).not.toHaveProperty(key);
    }
  });
});

describe('goal judge match gate', () => {
  test('rejects complete, request review, and moves into done or review without match', () => {
    const current = board(runningGoal());
    expect(() =>
      applyBoardCommand(current, {
        type: 'completeCard',
        input: { id: 'a', summary: 'Done', nowIso: NOW },
      }),
    ).toThrow('Goal judge match required');
    expect(() =>
      applyBoardCommand(current, {
        type: 'requestReview',
        input: { id: 'a', summary: 'Review', nowIso: NOW },
      }),
    ).toThrow('Goal judge match required');
    for (const columnId of ['done', 'review'] as const) {
      expect(() =>
        applyBoardCommand(current, {
          type: 'moveCard',
          input: { id: 'a', columnId, nowIso: NOW },
        }),
      ).toThrow('Goal judge match required');
    }
    expect(current.tasks[0]?.columnId).toBe('running');
  });

  test('allows complete after match and clears runtime while preserving goal', () => {
    const matched = applyGoal(
      board(runningGoal({ goalMoveCount: 1, goalLastJudgedReplyHash: HASH_A })),
      'match',
      HASH_B,
    ).board;
    const completed = applyBoardCommand(matched, {
      type: 'completeCard',
      input: { id: 'a', summary: 'Done', nowIso: NOW },
    }).board.tasks[0];

    expect(completed).toMatchObject({ columnId: 'done', goal: true, goalMoveLimit: 3 });
    expect(completed).not.toHaveProperty('goalMoveCount');
    expect(completed).not.toHaveProperty('goalJudgeStatus');
    expect(completed).not.toHaveProperty('goalLastJudgedReplyHash');
  });

  test('allows request review after match and clears runtime', () => {
    const matched = board(
      runningGoal({
        goalJudgeStatus: 'match',
        goalMoveCount: 2,
        goalLastJudgedReplyHash: HASH_A,
      }),
    );
    const reviewed = applyBoardCommand(matched, {
      type: 'requestReview',
      input: { id: 'a', summary: 'Please review', nowIso: NOW },
    }).board.tasks[0];

    expect(reviewed).toMatchObject({ columnId: 'review', goal: true, goalMoveLimit: 3 });
    expect(reviewed).not.toHaveProperty('goalMoveCount');
    expect(reviewed).not.toHaveProperty('goalJudgeStatus');
    expect(reviewed).not.toHaveProperty('goalLastJudgedReplyHash');
  });
});

describe('goal judge commands', () => {
  test('records and clears pending status with events', () => {
    const pending = applyBoardCommand(board(runningGoal()), {
      type: 'recordGoalJudgePending',
      input: { cardId: 'a', nowIso: NOW },
    });
    expect(pending.board.tasks[0]?.goalJudgeStatus).toBe('pending');
    expect(pending.events).toContainEqual(
      expect.objectContaining({ kind: 'card.goal_judge_pending', cardId: 'a' }),
    );

    const cleared = applyBoardCommand(pending.board, {
      type: 'clearGoalJudgePending',
      input: { cardId: 'a', nowIso: NOW },
    });
    expect(cleared.board.tasks[0]).not.toHaveProperty('goalJudgeStatus');
    expect(cleared.events).toContainEqual(
      expect.objectContaining({ kind: 'card.goal_judge_pending_cleared', cardId: 'a' }),
    );
  });

  test('rejects apply goal judge preconditions', () => {
    const invalid = [
      board(seed('a', 'running', { assigneeSessionId: 'session' })),
      board(seed('a', 'todo', { goal: true, assigneeSessionId: 'session' })),
      board(seed('a', 'running', { goal: true })),
    ];
    for (const current of invalid) {
      expect(() => applyGoal(current, 'match', HASH_A)).toThrow();
    }
  });

  test('duplicate reply hash is a no-op', () => {
    const current = board(
      runningGoal({
        goalMoveCount: 2,
        goalLastJudgedReplyHash: HASH_A,
        goalJudgeStatus: 'pending',
      }),
    );
    const result = applyGoal(current, 'continue', HASH_A);

    expect(result.board).toEqual(current);
    expect(result.events).toEqual([]);
  });

  test('continue-failed reply requires retryGoalContinue', () => {
    expect(() =>
      applyGoal(board(runningGoal({ goalContinueFailedReplyHash: HASH_A })), 'continue', HASH_A),
    ).toThrow('Use retryGoalContinue');
  });

  test('match increments count, sets hash, and emits judged event', () => {
    const result = applyGoal(board(runningGoal({ goalMoveCount: 1 })), 'match', HASH_A, 'Met it');
    const card = result.board.tasks[0];

    expect(card).toMatchObject({
      goalMoveCount: 2,
      goalJudgeStatus: 'match',
      goalLastJudgedReplyHash: HASH_A,
    });
    expect(result.events).toContainEqual(
      expect.objectContaining({
        kind: 'card.goal_judged',
        cardId: 'a',
        verdict: 'match',
        reason: 'Met it',
        replyHash: HASH_A,
      }),
    );
  });

  test('limit one blocks the first continue after increment', () => {
    const result = applyGoal(
      board(runningGoal({ goalMoveLimit: 1, goalMoveCount: 0 })),
      'continue',
      HASH_A,
      'Keep working',
    );
    const card = result.board.tasks[0];

    expect(card).toMatchObject({
      columnId: 'blocked',
      blockType: 'needs_input',
      blockReason: 'Keep working',
      goal: true,
      goalMoveLimit: 1,
    });
    expect(card).not.toHaveProperty('goalMoveCount');
    expect(result.events).toContainEqual(
      expect.objectContaining({ kind: 'card.goal_judged', verdict: 'continue' }),
    );
  });

  test('limit three allows two continues then blocks the third', () => {
    const first = applyGoal(board(runningGoal({ goalMoveLimit: 3 })), 'continue', HASH_A).board;
    const second = applyGoal(first, 'continue', HASH_B).board;
    const third = applyGoal(second, 'continue', 'c'.repeat(64)).board;

    expect(first.tasks[0]).toMatchObject({ columnId: 'running', goalMoveCount: 1 });
    expect(second.tasks[0]).toMatchObject({ columnId: 'running', goalMoveCount: 2 });
    expect(third.tasks[0]).toMatchObject({
      columnId: 'blocked',
      blockType: 'needs_input',
      goal: true,
      goalMoveLimit: 3,
    });
  });

  test('unlimited continue remains running without a service send', () => {
    const { goalMoveLimit: _limit, ...withoutLimit } = runningGoal();
    const result = applyGoal(board(withoutLimit), 'continue', HASH_A);

    expect(result.board.tasks[0]).toMatchObject({
      columnId: 'running',
      goalMoveCount: 1,
      goalLastJudgedReplyHash: HASH_A,
    });
  });

  test('unreachable blocks with needs_input and judge reason', () => {
    const result = applyGoal(board(runningGoal()), 'unreachable', HASH_A, 'Cannot meet');
    expect(result.board.tasks[0]).toMatchObject({
      columnId: 'blocked',
      blockType: 'needs_input',
      blockReason: 'Cannot meet',
      goal: true,
      goalMoveLimit: 3,
    });
  });

  test('retryGoalContinue keeps count unchanged and reserves the failed reply hash', () => {
    const current = board(
      runningGoal({
        goalMoveCount: 2,
        goalContinueFailedReplyHash: HASH_A,
      }),
    );
    const result = applyBoardCommand(current, {
      type: 'retryGoalContinue',
      input: { cardId: 'a', replyText: 'worker reply', replyHash: HASH_A, nowIso: NOW },
    });
    const card = result.board.tasks[0];

    expect(card).toMatchObject({
      columnId: 'running',
      goalMoveCount: 2,
      goalLastJudgedReplyHash: HASH_A,
    });
    expect(card).not.toHaveProperty('goalContinueFailedReplyHash');
  });
});

describe('goal runtime reset and field preservation', () => {
  test('leaving running clears goal runtime and preserves goal, tenant, and pin', () => {
    const current = board(
      runningGoal({
        tenant: 'acme',
        skills: ['skill'],
        model: 'model',
        modelProvider: 'provider',
        goalMoveCount: 2,
        goalJudgeStatus: 'pending',
        goalLastJudgedReplyHash: HASH_A,
        goalContinueFailedReplyHash: HASH_B,
      }),
    );
    const next = moveCard(current, { id: 'a', columnId: 'todo', nowIso: NOW });
    const card = next.tasks[0];

    expect(card).toMatchObject({
      columnId: 'todo',
      goal: true,
      goalMoveLimit: 3,
      tenant: 'acme',
      skills: ['skill'],
      model: 'model',
      modelProvider: 'provider',
    });
    for (const key of [
      'goalMoveCount',
      'goalJudgeStatus',
      'goalLastJudgedReplyHash',
      'goalContinueFailedReplyHash',
    ]) {
      expect(card).not.toHaveProperty(key);
    }
  });

  test('startCardSession clears prior goal runtime while preserving goal and limit', () => {
    const current = board(
      seed('a', 'ready', {
        assigneeProjectId: 'project',
        goal: true,
        goalMoveLimit: 2,
        goalMoveCount: 1,
        goalJudgeStatus: 'pending',
        goalLastJudgedReplyHash: HASH_A,
      }),
    );
    const next = applyBoardCommand(current, {
      type: 'startCardSession',
      input: { id: 'a', projectId: 'project', sessionId: 'new-session', nowIso: NOW },
    }).board.tasks[0];

    expect(next).toMatchObject({
      columnId: 'running',
      goal: true,
      goalMoveLimit: 2,
      assigneeSessionId: 'new-session',
    });
    expect(next).not.toHaveProperty('goalMoveCount');
    expect(next).not.toHaveProperty('goalJudgeStatus');
    expect(next).not.toHaveProperty('goalLastJudgedReplyHash');
  });

  test('link, assignee, and block operations preserve goal fields', () => {
    const parent = seed('parent', 'done');
    const child = seed('child', 'ready', {
      goal: true,
      goalMoveLimit: 2,
      tenant: 'acme',
      skills: ['skill'],
      model: 'model',
      modelProvider: 'provider',
    });
    const linked = linkCardParent(board(child, parent), {
      childId: 'child',
      parentId: 'parent',
      nowIso: NOW,
    });
    expect(linked.tasks.find((task) => task.id === 'child')).toMatchObject({
      goal: true,
      goalMoveLimit: 2,
      tenant: 'acme',
    });

    const assigned = applyBoardCommand(linked, {
      type: 'setCardAssignee',
      input: { id: 'child', projectId: 'project', nowIso: NOW },
    }).board;
    expect(assigned.tasks.find((task) => task.id === 'child')).toMatchObject({
      goal: true,
      goalMoveLimit: 2,
    });

    const blocked = applyBoardCommand(assigned, {
      type: 'blockCard',
      input: { id: 'child', reason: 'Needs input', nowIso: NOW },
    }).board;
    expect(blocked.tasks.find((task) => task.id === 'child')).toMatchObject({
      goal: true,
      goalMoveLimit: 2,
    });
  });
});

describe('goal loop domain purity', () => {
  test('goalLoop has no host or runtime dependencies', async () => {
    const source = await Bun.file('src/domain/goalLoop.ts').text();
    expect(source).not.toMatch(/\b(document|window|Date|crypto|randomUUID)\b/);
    expect(source).not.toContain('@openchamber/sdk');
    expect(source).not.toContain('toISOString');
    expect(source).not.toMatch(/\bfs\b/);
  });
});
