import { describe, expect, test } from 'bun:test';
import {
  AUTO_ANSWER_REQUIRES,
  BOARD_COLUMNS,
  type BoardCatalog,
  type BoardState,
  classifySessionRole,
  explainDispatchIdle,
  setBoardDispatcherSettings,
  workerWriteRefusal,
} from '../src/domain/index.ts';
import { seedCard } from './support/host.ts';

const NOW = '2026-12-16T12:00:00.000Z';

function board(tasks: BoardState['tasks']): BoardState {
  return { columns: BOARD_COLUMNS, tasks };
}

function catalog(entries: BoardCatalog['boards']): BoardCatalog {
  return { boards: entries };
}

function entry(
  slug: string,
  tasks: BoardState['tasks'],
  archived = false,
): BoardCatalog['boards'][number] {
  return {
    slug,
    name: slug,
    description: '',
    ...(archived ? { archived: true as const } : {}),
    board: board(tasks),
    events: [],
  };
}

describe('session role', () => {
  test('one running card is a worker; none is an orchestrator; two is ambiguous; archived is ignored', () => {
    const running = seedCard('own', 'running', 'Own', undefined, 'proj', undefined, 'sess');
    const one = classifySessionRole(catalog([entry('live', [running])]), 'sess');
    expect(one).toEqual({ kind: 'worker', boardSlug: 'live', cardId: 'own' });
    expect(classifySessionRole(catalog([entry('live', [running])]), 'other')).toEqual({
      kind: 'orchestrator',
    });
    const second = seedCard('other', 'running', 'Other', undefined, 'proj', undefined, 'sess');
    expect(classifySessionRole(catalog([entry('live', [running, second])]), 'sess')).toEqual({
      kind: 'ambiguous',
    });
    expect(
      classifySessionRole(catalog([entry('old', [running], true), entry('live', [])]), 'sess'),
    ).toEqual({ kind: 'orchestrator' });
    expect(workerWriteRefusal('own', true, { kind: 'unblock' })).toBe(
      'Worker cannot unblock a card',
    );
  });

  test('one attached triage session is triage, not an orchestrator', () => {
    const triage = seedCard('plan', 'triage', 'Plan', undefined, 'proj', undefined, 'triage-1');
    expect(classifySessionRole(catalog([entry('live', [triage])]), 'triage-1')).toEqual({
      kind: 'triage',
      boardSlug: 'live',
      cardId: 'plan',
    });
  });

  test('mixed worker and triage assignment is ambiguous', () => {
    const running = seedCard('own', 'running', 'Own', undefined, 'proj', undefined, 'sess');
    const triage = seedCard('plan', 'triage', 'Plan', undefined, 'proj', undefined, 'sess');
    expect(
      classifySessionRole(catalog([entry('live', [running]), entry('other', [triage])]), 'sess'),
    ).toEqual({ kind: 'ambiguous' });
  });

  test('a detached triage claim is not a triage role', () => {
    const closed = seedCard('plan', 'triage', 'Plan', undefined, 'proj');
    expect(classifySessionRole(catalog([entry('live', [closed])]), 'triage-1')).toEqual({
      kind: 'orchestrator',
    });
  });
});

describe('agent ask policy', () => {
  test('auto-answer requires a decision and a message; stop omits them', () => {
    const saved = setBoardDispatcherSettings(board([]), {
      agentAskPolicy: 'stop',
      agentPermissionDecision: null,
      agentQuestionMessage: null,
      nowIso: NOW,
    });
    expect(saved.agentAskPolicy).toBe('stop');
    expect(saved.agentPermissionDecision).toBeUndefined();
    expect(() =>
      setBoardDispatcherSettings(board([]), {
        agentAskPolicy: 'auto-answer',
        agentPermissionDecision: null,
        agentQuestionMessage: null,
        nowIso: NOW,
      }),
    ).toThrow(AUTO_ANSWER_REQUIRES);
    const answered = setBoardDispatcherSettings(board([]), {
      agentAskPolicy: 'auto-answer',
      agentPermissionDecision: 'deny',
      agentQuestionMessage: 'No',
      nowIso: NOW,
    });
    expect(answered).toMatchObject({
      agentAskPolicy: 'auto-answer',
      agentPermissionDecision: 'deny',
      agentQuestionMessage: 'No',
    });
  });
});

describe('blocked idle reasons', () => {
  test('blocked cards append needs_input, dependency, and capability after ready reasons', () => {
    const reasons = explainDispatchIdle(
      {
        ...board([
          seedCard('ready', 'ready', 'Ready'),
          {
            ...seedCard('need', 'blocked', 'Need'),
            blockType: 'needs_input',
            blockReason: 'ask',
            blockRetryCount: 1,
            awaitingInput: 'question',
          },
          {
            ...seedCard('dep', 'blocked', 'Dep'),
            blockType: 'dependency',
            blockReason: 'parent',
            blockRetryCount: 1,
          },
          {
            ...seedCard('cap', 'blocked', 'Cap'),
            blockType: 'capability',
            blockReason: 'tool',
            blockRetryCount: 1,
          },
        ]),
        maxConcurrentRunning: 1,
      },
      NOW,
    );
    expect(reasons.reasons.map((reason) => reason.code)).toEqual([
      'failure_limit_unset',
      'missing_project',
      'blocked_needs_input',
      'blocked_dependency',
      'blocked_capability',
    ]);
    expect(reasons.reasons[2]?.message).toBe('Blocked needs input: question');
    expect(reasons.reasons[3]?.message).toBe('Blocked on a dependency');
    expect(reasons.reasons[4]?.message).toBe('Blocked on capability: tool');
  });
});
