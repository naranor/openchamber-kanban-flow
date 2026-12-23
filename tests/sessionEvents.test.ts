import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { readSessionEventRequest } from '@openchamber/sdk';
import { createDefaultCatalogEntry } from '../src/domain/index.ts';
import {
  AUTO_BLOCK_TYPE,
  commandForPlan,
  commandsForPlan,
  EMPTY_REPLY_REASON,
  findSessionCards,
  isHandledEventType,
  sessionEventScope,
  parseSessionEvent,
  planSessionEvent,
  TURN_FAILED_PREFIX,
  TURN_FAILED_REASON,
} from '../src/service/sessionEvents.ts';
import { boardOf, seedCard } from './support/host.ts';
import { eventOf, failedContent, finishedContent } from './support/sessionEvents.ts';

describe('fixture', () => {
  test('eventOf is accepted by the SDK parser', () => {
    const body = eventOf('turn-finished', 's1', { content: finishedContent('hi') });
    expect(readSessionEventRequest(JSON.stringify(body))).not.toBeNull();
  });
});

describe('parseSessionEvent and isHandledEventType', () => {
  test('rejects absent, null, non-object and incomplete bodies', () => {
    for (const body of [undefined, null, 'text', 42, {}]) {
      expect(parseSessionEvent(body)).toBeUndefined();
    }
  });

  test('rejects content whose type differs from the event type', () => {
    const body = eventOf('turn-finished', 's1', { content: failedContent('Err', 'x') });
    expect(parseSessionEvent(body)).toBeUndefined();
  });

  test('accepts turn-finished and turn-failed', () => {
    const finished = parseSessionEvent(
      eventOf('turn-finished', 's1', { content: finishedContent('ok') }),
    );
    expect(finished?.event.type).toBe('turn-finished');
    expect(finished?.event.session.id).toBe('s1');
    const failed = parseSessionEvent(
      eventOf('turn-failed', 's2', { content: failedContent('Err', 'x') }),
    );
    expect(failed?.event.type).toBe('turn-failed');
  });

  test('only terminal turn types and the two ask types are handled', () => {
    expect(isHandledEventType('turn-finished')).toBe(true);
    expect(isHandledEventType('turn-failed')).toBe(true);
    expect(isHandledEventType('question-asked')).toBe(true);
    expect(isHandledEventType('permission-asked')).toBe(true);
    expect(isHandledEventType('turn-started')).toBe(false);
    expect(isHandledEventType('session-deleted')).toBe(false);
  });
});

describe('findSessionCards', () => {
  test('matches running cards on non-archived boards by session id only', () => {
    const live = createDefaultCatalogEntry(
      boardOf(
        seedCard('a', 'running', 'a', undefined, 'p1', undefined, 's1'),
        seedCard('b', 'todo', 'b', undefined, 'p1', undefined, 's1'),
      ),
      [],
    );
    const archived = {
      ...createDefaultCatalogEntry(
        boardOf(seedCard('z', 'running', 'z', undefined, 'p1', undefined, 's1')),
        [],
      ),
      slug: 'old',
      archived: true as const,
    };
    const found = findSessionCards({ boards: [live, archived] }, 's1', 'terminal');
    expect(found.map((match) => match.card.id)).toEqual(['a']);
  });

  test('terminal scope also matches awaiting-blocked cards, ask scope does not', () => {
    const awaiting = {
      ...seedCard('w', 'blocked', 'w', undefined, 'p1', undefined, 's1'),
      blockType: 'needs_input' as const,
      awaitingInput: 'question' as const,
    };
    const plainBlocked = {
      ...seedCard('x', 'blocked', 'x', undefined, 'p1', undefined, 's1'),
      blockType: 'needs_input' as const,
      blockReason: 'r',
    };
    const entry = createDefaultCatalogEntry(
      boardOf(
        awaiting,
        plainBlocked,
        seedCard('a', 'running', 'a', undefined, 'p1', undefined, 's1'),
      ),
      [],
    );
    const ids = (scope: 'ask' | 'terminal') =>
      findSessionCards({ boards: [entry] }, 's1', scope).map((match) => match.card.id);
    expect(ids('terminal')).toEqual(['w', 'a']);
    expect(ids('ask')).toEqual(['a']);
  });

  test('scope is chosen by event type', () => {
    expect(sessionEventScope('question-asked')).toBe('ask');
    expect(sessionEventScope('permission-asked')).toBe('ask');
    expect(sessionEventScope('turn-finished')).toBe('terminal');
    expect(sessionEventScope('turn-failed')).toBe('terminal');
  });
});

describe('planSessionEvent ask events', () => {
  test('question and permission plan to await-input', () => {
    expect(plan('question-asked', undefined)).toEqual({
      kind: 'await-input',
      awaitingInput: 'question',
    });
    expect(plan('permission-asked', undefined)).toEqual({
      kind: 'await-input',
      awaitingInput: 'permission',
    });
  });

  test('form ask becomes question text', () => {
    expect(
      plan('question-asked', {
        type: 'question-asked',
        sessionTitle: null,
        ask: {
          kind: 'form',
          id: 'frm-1',
          title: 'Pick a path',
          fields: [
            {
              key: 'decision',
              type: 'string',
              title: 'Decision',
              description: 'Choose one',
              required: true,
              options: [
                { value: 'a', label: 'A' },
                { value: 'b', label: 'B' },
              ],
            },
          ],
        },
      }),
    ).toEqual({
      kind: 'await-input',
      awaitingInput: 'question',
      questionText: 'Pick a path\nDecision\nChoose one\nA\nB',
    });
  });

  test('page ask keeps the host title', () => {
    expect(
      plan('question-asked', {
        type: 'question-asked',
        sessionTitle: null,
        ask: { kind: 'page', id: 'page-1', title: 'Page' },
      }),
    ).toEqual({ kind: 'await-input', awaitingInput: 'question', questionText: 'Page' });
  });
});

function plan(type: string, content: unknown, board = boardOf(seedCard('c', 'running'))) {
  const event = parseSessionEvent(eventOf(type, 's1', content === undefined ? {} : { content }));
  if (event === undefined) throw new Error('fixture rejected');
  const card = board.tasks.find((task) => task.id === 'c');
  if (card === undefined) throw new Error('card missing');
  return planSessionEvent(event, board, card);
}

describe('planSessionEvent turn-finished', () => {
  test('non-blank reply reviews with the reply verbatim', () => {
    expect(plan('turn-finished', finishedContent('  Done.\n'))).toEqual({
      kind: 'review',
      summary: '  Done.\n',
    });
  });

  test('blank reply blocks with the empty-reply reason', () => {
    expect(plan('turn-finished', finishedContent(' \n '))).toEqual({
      kind: 'block',
      reason: EMPTY_REPLY_REASON,
    });
  });

  test('missing content or non-string reply is ignored with a log', () => {
    expect(plan('turn-finished', undefined).kind).toBe('ignore-logged');
    const notAString = { type: 'turn-finished', sessionTitle: null, reply: 5 };
    expect(plan('turn-finished', notAString).kind).toBe('ignore-logged');
  });

  test('open direct parents still request review', () => {
    const board = boardOf(
      seedCard('p1', 'todo', 'Alpha'),
      seedCard('p2', 'ready', 'Beta'),
      seedCard('c', 'running', 'c', undefined, undefined, ['p1', 'p2']),
    );
    expect(plan('turn-finished', finishedContent('Done'), board)).toEqual({
      kind: 'review',
      summary: 'Done',
    });
  });
});

describe('planSessionEvent turn-failed', () => {
  const cases: ReadonlyArray<readonly [string, unknown, string]> = [
    [
      'type and message',
      failedContent('RateLimit', 'slow down'),
      `${TURN_FAILED_PREFIX}RateLimit: slow down`,
    ],
    ['blank message', failedContent('RateLimit', '  '), `${TURN_FAILED_PREFIX}RateLimit`],
    ['blank type', failedContent(' ', 'slow down'), `${TURN_FAILED_PREFIX}slow down`],
    ['both blank', failedContent('', ' '), TURN_FAILED_REASON],
    [
      'malformed error',
      { type: 'turn-failed', sessionTitle: null, error: 'boom' },
      TURN_FAILED_REASON,
    ],
    ['no content', undefined, TURN_FAILED_REASON],
  ];
  for (const [name, content, reason] of cases) {
    test(name, () => {
      expect(plan('turn-failed', content)).toEqual({ kind: 'block', reason });
    });
  }

  test('open parents do not change a failed turn', () => {
    const board = boardOf(
      seedCard('p1', 'todo', 'Alpha'),
      seedCard('c', 'running', 'c', undefined, undefined, ['p1']),
    );
    expect(plan('turn-failed', failedContent('E', 'm'), board)).toEqual({
      kind: 'block',
      reason: `${TURN_FAILED_PREFIX}E: m`,
    });
  });
});

describe('commandForPlan', () => {
  test('review plan becomes requestReview', () => {
    expect(commandForPlan({ kind: 'review', summary: 'S' }, 'c', 'T')).toEqual({
      type: 'requestReview',
      input: { id: 'c', summary: 'S', nowIso: 'T' },
    });
  });

  test('block plan becomes blockCard with the auto block type', () => {
    expect(AUTO_BLOCK_TYPE).toBe('needs_input');
    expect(commandForPlan({ kind: 'block', reason: 'R' }, 'c', 'T')).toEqual({
      type: 'blockCard',
      input: { id: 'c', reason: 'R', blockType: AUTO_BLOCK_TYPE, nowIso: 'T' },
    });
  });
});

describe('commandsForPlan', () => {
  const awaiting = {
    ...seedCard('c', 'blocked', 'c', undefined, 'p1', undefined, 's1'),
    blockType: 'needs_input' as const,
    awaitingInput: 'question' as const,
  };

  test('await-input plan becomes blockAwaitingInput', () => {
    expect(commandForPlan({ kind: 'await-input', awaitingInput: 'permission' }, 'c', 'T')).toEqual({
      type: 'blockAwaitingInput',
      input: { id: 'c', kind: 'permission', nowIso: 'T' },
    });
  });

  test('running card gets the single command', () => {
    expect(
      commandsForPlan({ kind: 'review', summary: 'S' }, seedCard('c', 'running'), 'T'),
    ).toEqual([{ type: 'requestReview', input: { id: 'c', summary: 'S', nowIso: 'T' } }]);
  });

  test('awaiting-blocked card is resumed first', () => {
    expect(commandsForPlan({ kind: 'review', summary: 'S' }, awaiting, 'T')).toEqual([
      { type: 'resumeBlockedSession', input: { id: 'c', nowIso: 'T' } },
      { type: 'requestReview', input: { id: 'c', summary: 'S', nowIso: 'T' } },
    ]);
  });
});

describe('sessionEvents.ts source rules', () => {
  test('has no fs, writes, timers, or banned session API names', () => {
    const source = readFileSync('src/service/sessionEvents.ts', 'utf8');
    expect(source).not.toMatch(/node:fs/);
    expect(source).not.toMatch(/writeFile|writeDocument/);
    expect(source).not.toMatch(/setTimeout|setInterval/);
    expect(source).not.toMatch(
      /startSession|openSession|listSessions|onSessions|listProjects|listWorktrees|host\.generate/,
    );
  });
});
