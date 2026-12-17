import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  addAgentComment,
  addComment,
  createEmptyBoard,
  findHotspotFileCardId,
  hotspotFileIdempotencyKey,
  hotspotPathFromCommentText,
  hotspotPathsEligibleForAction,
  hotspotPathsForCardActions,
  hotspotPathsOnBoard,
  type CardComment,
  type TaskCard,
} from '../src/domain/index.ts';

const NOW = '2026-12-05T12:00:00.000Z';

function humanComment(text: string): CardComment {
  return { author: 'Ann', authorKind: 'human', text, createdAtIso: NOW };
}

function task(
  id: string,
  comments?: readonly CardComment[],
  extra: Partial<TaskCard> = {},
): TaskCard {
  return {
    id,
    title: id,
    description: '',
    columnId: 'todo',
    createdAtIso: NOW,
    updatedAtIso: NOW,
    ...(comments === undefined || comments.length === 0 ? {} : { comments }),
    ...extra,
  };
}

function board(...tasks: TaskCard[]) {
  return { ...createEmptyBoard(), userLabel: 'Ann', tasks };
}

describe('hotspot comment domain', () => {
  test('prefix is case-sensitive and empty suffix is not hotspot', () => {
    expect(hotspotPathFromCommentText('Hotspot:src/a.ts')).toBeUndefined();
    expect(hotspotPathFromCommentText(' hotspot:src/a.ts')).toBeUndefined();
    expect(hotspotPathFromCommentText('hotspot:')).toBeUndefined();
    expect(hotspotPathFromCommentText('hotspot:   ')).toBeUndefined();
    expect(hotspotPathFromCommentText('hotspot:src/a.ts')).toBe('src/a.ts');
  });

  test('path equality is exact string without trim', () => {
    const counts = hotspotPathsOnBoard(
      board(
        task('a', [humanComment('hotspot: src/x')]),
        task('b', [humanComment('hotspot:src/x')]),
      ),
    );
    expect(counts.get(' src/x')).toBe(1);
    expect(counts.get('src/x')).toBe(1);
    expect(
      hotspotPathsEligibleForAction(board(task('a', [humanComment('hotspot:src/x')]))).size,
    ).toBe(0);
    expect(
      hotspotPathsEligibleForAction(
        board(
          task('a', [humanComment('hotspot:src/x')]),
          task('b', [humanComment('hotspot:src/x')]),
        ),
      ).has('src/x'),
    ).toBe(true);
  });

  test('card actions only for eligible paths on that card', () => {
    const state = board(
      task('a', [humanComment('hotspot:src/a.ts'), humanComment('hotspot:src/b.ts')]),
      task('b', [humanComment('hotspot:src/a.ts')]),
      task('c', [humanComment('hotspot:src/b.ts')]),
      task('d', [humanComment('hotspot:src/lonely.ts')]),
    );
    const cardA = state.tasks[0];
    const cardD = state.tasks[3];
    if (cardA === undefined || cardD === undefined) {
      throw new Error('fixture tasks missing');
    }
    expect(hotspotPathsForCardActions(state, cardA)).toEqual(['src/a.ts', 'src/b.ts']);
    expect(hotspotPathsForCardActions(state, cardD)).toEqual([]);
  });

  test('findHotspotFileCardId matches title and description', () => {
    const state = board(
      task('a', undefined, { title: 'src/f.ts', description: 'src/f.ts', columnId: 'triage' }),
    );
    expect(findHotspotFileCardId(state, 'src/f.ts')).toBe('a');
    expect(findHotspotFileCardId(state, 'src/other.ts')).toBeUndefined();
  });

  test('hotspot idempotency key uses verbatim path', () => {
    expect(hotspotFileIdempotencyKey('pkg/mod.ts')).toBe('hotspot-file:pkg/mod.ts');
  });

  test('comment append preserves lineage fields', () => {
    const rich = task('c1', undefined, {
      tenant: 't1',
      skills: ['s'],
      model: 'm',
      modelProvider: 'p',
      goal: true,
      goalMoveLimit: 2,
      prCompletionContract: 'acme/app',
      prBoundUrl: 'https://github.com/acme/app/pull/1',
    });
    const afterHuman = addComment(board(rich), { id: 'c1', text: 'hotspot:src/x.ts', nowIso: NOW });
    const humanCard = afterHuman.tasks[0];
    if (humanCard === undefined) {
      throw new Error('card missing');
    }
    expect(humanCard.tenant).toBe('t1');
    expect(humanCard.prBoundUrl).toBe('https://github.com/acme/app/pull/1');

    const afterAgent = addAgentComment(board(rich), {
      id: 'c1',
      author: 'bot',
      text: 'hotspot:src/y.ts',
      nowIso: NOW,
    });
    const agentCard = afterAgent.tasks[0];
    if (agentCard === undefined) {
      throw new Error('card missing');
    }
    expect(agentCard.goal).toBe(true);
    expect(agentCard.prCompletionContract).toBe('acme/app');
  });

  test('domain hotspot module has no forbidden imports', () => {
    const src = readFileSync('src/domain/hotspotComments.ts', 'utf8');
    expect(src).not.toContain('@openchamber/sdk');
    expect(src).not.toContain('document');
    expect(src).not.toContain('Date');
  });
});
