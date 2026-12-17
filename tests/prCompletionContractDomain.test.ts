import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  applyBoardCommand,
  createEmptyBoard,
  eventsForCard,
  updateCard,
  type BoardCommand,
  type BoardState,
  type TaskCard,
} from '../src/domain/index.ts';

const NOW = '2026-12-05T12:00:00.000Z';

function task(id: string, overrides: Partial<TaskCard> = {}): TaskCard {
  return {
    id,
    title: id,
    description: '',
    columnId: 'ready',
    createdAtIso: NOW,
    updatedAtIso: NOW,
    ...overrides,
  };
}

function board(...tasks: TaskCard[]): BoardState {
  return { ...createEmptyBoard(), tasks };
}

describe('pr completion contract domain', () => {
  test('updateCard accepts owner/repo and URL shape; ignores search hash trailing slash', () => {
    const state = board(task('c1'));
    const withRepo = updateCard(state, {
      id: 'c1',
      title: 'c1',
      description: '',
      priorityText: '',
      nowIso: NOW,
      prCompletionContract: 'acme/app',
    });
    expect(withRepo.tasks[0]?.prCompletionContract).toBe('acme/app');
    expect(withRepo.tasks[0]?.prBoundUrl).toBeUndefined();

    const withUrl = updateCard(withRepo, {
      id: 'c1',
      title: 'c1',
      description: '',
      priorityText: '',
      nowIso: NOW,
      prCompletionContract: 'https://github.com/acme/app/pull/2?check=1#frag',
    });
    expect(withUrl.tasks[0]?.prCompletionContract).toBe(
      'https://github.com/acme/app/pull/2?check=1#frag',
    );

    const withSlash = updateCard(state, {
      id: 'c1',
      title: 'c1',
      description: '',
      priorityText: '',
      nowIso: NOW,
      prCompletionContract: 'https://github.com/acme/app/pull/3/',
    });
    expect(withSlash.tasks[0]?.prCompletionContract).toBe('https://github.com/acme/app/pull/3/');
  });

  test('updateCard rejects invalid shapes', () => {
    expect(() =>
      updateCard(board(task('c1')), {
        id: 'c1',
        title: 'c1',
        description: '',
        priorityText: '',
        nowIso: NOW,
        prCompletionContract: 'not a contract',
      }),
    ).toThrow('Invalid pull request completion contract');
    expect(() =>
      updateCard(board(task('c1')), {
        id: 'c1',
        title: 'c1',
        description: '',
        priorityText: '',
        nowIso: NOW,
        prCompletionContract: 'acme/app#1',
      }),
    ).toThrow('Invalid pull request completion contract');
    expect(() =>
      updateCard(board(task('c1')), {
        id: 'c1',
        title: 'c1',
        description: '',
        priorityText: '',
        nowIso: NOW,
        prCompletionContract: 'acme/app/pull/1',
      }),
    ).toThrow('Invalid pull request completion contract');
  });

  test('clear null clears contract and bind; non-clear keeps bind; key-absent leaves both', () => {
    const withBoth = board(
      task('c1', {
        prCompletionContract: 'acme/app',
        prBoundUrl: 'https://github.com/acme/app/pull/1',
      }),
    );
    const cleared = updateCard(withBoth, {
      id: 'c1',
      title: 'c1',
      description: '',
      priorityText: '',
      nowIso: NOW,
      prCompletionContract: null,
    });
    expect(cleared.tasks[0]?.prCompletionContract).toBeUndefined();
    expect(cleared.tasks[0]?.prBoundUrl).toBeUndefined();

    const kept = updateCard(withBoth, {
      id: 'c1',
      title: 'c1',
      description: '',
      priorityText: '',
      nowIso: NOW,
      prCompletionContract: 'https://github.com/acme/app/pull/9',
    });
    expect(kept.tasks[0]?.prCompletionContract).toBe('https://github.com/acme/app/pull/9');
    expect(kept.tasks[0]?.prBoundUrl).toBe('https://github.com/acme/app/pull/1');

    const absent = updateCard(withBoth, {
      id: 'c1',
      title: 'renamed',
      description: '',
      priorityText: '',
      nowIso: NOW,
    });
    expect(absent.tasks[0]?.prCompletionContract).toBe('acme/app');
    expect(absent.tasks[0]?.prBoundUrl).toBe('https://github.com/acme/app/pull/1');
  });

  test('CardUpdatedField includes prCompletionContract on change', () => {
    const result = applyBoardCommand(board(task('c1')), {
      type: 'updateCard',
      input: {
        id: 'c1',
        title: 'c1',
        description: '',
        priorityText: '',
        nowIso: NOW,
        prCompletionContract: 'acme/app',
      },
    });
    const updated = result.events.find((event) => event.kind === 'card.updated');
    expect(updated && 'changedFields' in updated ? updated.changedFields : undefined).toContain(
      'prCompletionContract',
    );
  });

  test('recordPrCompletionRejected appends one event with contiguous seq; no column/bind change', () => {
    const card = task('c1', {
      columnId: 'review',
      prCompletionContract: 'acme/app',
      prBoundUrl: 'https://github.com/acme/app/pull/1',
    });
    const result = applyBoardCommand(board(card), {
      type: 'recordPrCompletionRejected',
      input: {
        cardId: 'c1',
        reason: 'checks pending',
        checkLinks: [{ name: 'ci', url: 'https://example.com/ci', state: 'pending' }],
        nowIso: NOW,
      },
    });
    expect(result.board.tasks[0]?.columnId).toBe('review');
    expect(result.board.tasks[0]?.prBoundUrl).toBe('https://github.com/acme/app/pull/1');
    expect(result.events).toEqual([
      {
        kind: 'card.pr_completion_rejected',
        cardId: 'c1',
        reason: 'checks pending',
        checkLinks: [{ name: 'ci', url: 'https://example.com/ci', state: 'pending' }],
        timestamp: NOW,
        seq: 1,
      },
    ]);
    expect(eventsForCard(result.events, 'c1').map((event) => event.kind)).toEqual([
      'card.pr_completion_rejected',
    ]);
  });

  test('lineage preserved on contract edit', () => {
    const card = task('c1', {
      tenant: 'acme',
      skills: ['s1'],
      model: 'm',
      modelProvider: 'p',
      goal: true,
      goalMoveLimit: 2,
    });
    const next = updateCard(board(card), {
      id: 'c1',
      title: 'c1',
      description: '',
      priorityText: '',
      nowIso: NOW,
      prCompletionContract: 'acme/app',
    });
    const out = next.tasks[0];
    expect(out?.tenant).toBe('acme');
    expect(out?.skills).toEqual(['s1']);
    expect(out?.model).toBe('m');
    expect(out?.modelProvider).toBe('p');
    expect(out?.goal).toBe(true);
    expect(out?.goalMoveLimit).toBe(2);
  });

  test('BoardCommand includes recordPrCompletionRejected; not confused with guest APPLY', () => {
    const typed: BoardCommand['type'] = 'recordPrCompletionRejected';
    expect(typed).toBe('recordPrCompletionRejected');
  });

  test('domain purity: no DOM Date crypto sdk in board events', () => {
    const boardSrc = readFileSync('src/domain/board.ts', 'utf8');
    const eventsSrc = readFileSync('src/domain/events.ts', 'utf8');
    for (const src of [boardSrc, eventsSrc]) {
      expect(src).not.toMatch(/\bdocument\b|\bwindow\b|\bDate\b|\bcrypto\b|@openchamber\/sdk/);
    }
  });
});
