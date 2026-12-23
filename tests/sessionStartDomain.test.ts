import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import * as domainBarrel from '../src/domain/index.ts';
import {
  BOARD_COLUMNS,
  type BoardFilters,
  type BoardState,
  buildSessionStartPrompt,
  type ColumnId,
  type ReadyToStartCard,
  type StartCardSessionInput,
  startCardSession,
  type TaskCard,
  validateCardReadyToStart,
} from '../src/domain/index.ts';

const NOW_ISO = '2026-12-05T01:00:00.000Z';

function makeTask(
  id: string,
  columnId: ColumnId,
  extra: Partial<TaskCard> & Record<string, unknown> = {},
): TaskCard {
  return {
    id,
    title: `Title ${id}`,
    description: '',
    columnId,
    createdAtIso: '2026-12-04T00:00:00.000Z',
    updatedAtIso: '2026-12-04T01:00:00.000Z',
    triageSpecified: true,
    ...extra,
  } as unknown as TaskCard;
}

function boardOf(
  opts: { readonly userLabel?: string; readonly filters?: BoardFilters },
  ...tasks: TaskCard[]
): BoardState {
  return {
    columns: BOARD_COLUMNS,
    tasks,
    ...(opts.userLabel === undefined ? {} : { userLabel: opts.userLabel }),
    ...(opts.filters === undefined ? {} : { filters: opts.filters }),
  };
}

describe('session-start domain barrel and purity', () => {
  test('exports validateCardReadyToStart, startCardSession, and buildSessionStartPrompt', () => {
    expect(typeof domainBarrel.validateCardReadyToStart).toBe('function');
    expect(typeof domainBarrel.startCardSession).toBe('function');
    expect(typeof domainBarrel.buildSessionStartPrompt).toBe('function');
  });

  test('src/domain/board.ts and src/domain/events.ts stay pure without DOM, clocks, or SDK imports', () => {
    for (const file of ['src/domain/board.ts', 'src/domain/events.ts']) {
      const src = readFileSync(file, 'utf8');
      expect(src).not.toMatch(/\b(document|window|Date|crypto|randomUUID|toISOString)\b/);
      expect(src).not.toContain('@openchamber/sdk');
    }
  });
});

describe('validateCardReadyToStart', () => {
  test('enforces exact error precedence and returns ReadyToStartCard when valid', () => {
    const openP1 = makeTask('p1', 'todo', { title: 'Open One' });
    const openP2 = makeTask('p2', 'running', { title: 'Open Two' });
    const closedP = makeTask('pc', 'done', { title: 'Closed' });
    const archivedP = makeTask('pa', 'archived', { title: 'Archived' });

    const todoCard = makeTask('c-todo', 'todo');
    const runningCard = makeTask('c-run', 'running');
    const startedCard = makeTask('c-started', 'ready', {
      assigneeProjectId: 'p1',
      assigneeSessionId: 'ses-existing',
    });
    const unassignedCard = makeTask('c-no-proj', 'ready');
    const blockedParentsCard = makeTask('c-open-parents', 'ready', {
      assigneeProjectId: 'proj-1',
      parentIds: ['pc', 'p1', 'p2'],
    });
    const danglingParentCard = makeTask('c-dangling', 'ready', {
      assigneeProjectId: 'proj-1',
      parentIds: ['ghost'],
    });
    const validCard = makeTask('c-valid', 'ready', {
      assigneeProjectId: 'proj-1',
      parentIds: ['pc', 'pa'],
    });

    const board = boardOf(
      {},
      openP1,
      openP2,
      closedP,
      archivedP,
      todoCard,
      runningCard,
      startedCard,
      unassignedCard,
      blockedParentsCard,
      danglingParentCard,
      validCard,
    );
    const snap = structuredClone(board);

    expect(() => validateCardReadyToStart(board, 'missing')).toThrow('Card not found: missing');
    expect(() => validateCardReadyToStart(board, 'c-todo')).toThrow(
      'Card must be in ready to start: todo',
    );
    expect(() => validateCardReadyToStart(board, 'c-run')).toThrow(
      'Card must be in ready to start: running',
    );
    expect(validateCardReadyToStart(board, 'c-started').assigneeSessionId).toBe('ses-existing');
    expect(() => validateCardReadyToStart(board, 'c-no-proj')).toThrow(
      'Project is required to start',
    );
    expect(validateCardReadyToStart(board, 'c-open-parents').id).toBe('c-open-parents');
    expect(validateCardReadyToStart(board, 'c-dangling').id).toBe('c-dangling');

    const ready: ReadyToStartCard = validateCardReadyToStart(board, 'c-valid');
    expect(ready.id).toBe('c-valid');
    expect(ready.assigneeProjectId).toBe('proj-1');
    expect(board).toEqual(snap);
  });
});

describe('startCardSession', () => {
  test('enforces validation check order before transition without mutating inputs', () => {
    const openParent = makeTask('p1', 'todo', { title: 'Blocker' });
    const readyCard = makeTask('c1', 'ready', { assigneeProjectId: 'proj-1' });
    const todoCard = makeTask('c-todo', 'todo');
    const board = boardOf({}, openParent, readyCard, todoCard);
    const snap = structuredClone(board);

    for (const blank of ['', '   ', '\t\n']) {
      expect(() =>
        startCardSession(board, {
          id: 'missing',
          projectId: blank,
          sessionId: blank,
          nowIso: NOW_ISO,
        }),
      ).toThrow('Project id is required');
      expect(() =>
        startCardSession(board, {
          id: 'missing',
          projectId: 'proj-1',
          sessionId: blank,
          nowIso: NOW_ISO,
        }),
      ).toThrow('Session id is required');
    }

    expect(() =>
      startCardSession(board, {
        id: 'missing',
        projectId: 'proj-1',
        sessionId: 'ses-1',
        nowIso: NOW_ISO,
      }),
    ).toThrow('Card not found: missing');

    expect(() =>
      startCardSession(board, {
        id: 'c-todo',
        projectId: 'proj-1',
        sessionId: 'ses-1',
        nowIso: NOW_ISO,
      }),
    ).toThrow('Card must be in ready to start: todo');

    expect(() =>
      startCardSession(board, {
        id: 'c1',
        projectId: 'proj-2',
        sessionId: 'ses-1',
        nowIso: NOW_ISO,
      }),
    ).toThrow('Assigned project changed during start: expected proj-2, got proj-1');

    expect(board).toEqual(snap);
  });

  test('transitions card in place, stores sessionId verbatim without length cap, and preserves board/sibling references', () => {
    const siblingA = makeTask('a', 'todo');
    const target = makeTask('b', 'ready', {
      priority: 2,
      assigneeProjectId: 'proj-1',
      parentIds: ['pc'],
      futureKey: 'keep',
    });
    const siblingC = makeTask('pc', 'done');
    const board = boardOf(
      { userLabel: 'Ann', filters: { search: 'b' } },
      siblingA,
      target,
      siblingC,
    );
    const snap = structuredClone(board);
    const input: StartCardSessionInput = {
      id: 'b',
      projectId: 'proj-1',
      sessionId: ' ses-1 ',
      nowIso: NOW_ISO,
    };
    const inputSnap = structuredClone(input);

    const next = startCardSession(board, input);
    const updated = next.tasks[1] as unknown as TaskCard & Record<string, unknown>;

    expect(next.tasks).toHaveLength(3);
    expect(next.tasks[0]).toBe(siblingA);
    expect(next.tasks[2]).toBe(siblingC);
    expect(updated.columnId).toBe('running');
    expect(updated.assigneeSessionId).toBe(' ses-1 ');
    expect(updated.assigneeProjectId).toBe('proj-1');
    expect(updated.updatedAtIso).toBe(NOW_ISO);
    expect(updated.priority).toBe(2);
    expect(updated.parentIds).toEqual(['pc']);
    expect(updated.futureKey).toBe('keep');
    expect(next.userLabel).toBe('Ann');
    expect(next.filters).toEqual({ search: 'b' });
    expect(board).toEqual(snap);
    expect(input).toEqual(inputSnap);

    // No domain length cap on sessionId.
    const hugeSession = 's'.repeat(100_000);
    const huge = startCardSession(board, { ...input, sessionId: hugeSession });
    expect(huge.tasks[1]?.assigneeSessionId).toBe(hugeSession);
  });
});

const SESSION_PROTOCOL = [
  'Protocol:',
  'End this card with one terminal tool: kanban_complete, kanban_request_review, or kanban_block.',
  'Do not call kanban_unblock. Do not kanban_move a card other than this one.',
  'kanban_heartbeat with an optional note is optional progress signaling for long steps.',
  'Before other board actions, call kanban_show for this card.',
  'Do not call a terminal tool while the work described on this card is unfinished.',
  'Follow-up work is a new card via kanban_create or kanban_create_graph.',
  'Call kanban_acquire_lock before work that explicitly requires exclusive use of a resource. A wait result ends this attempt without permission to proceed.',
  'When a direct child is not done or archived and its title starts with "QA:" or "Release:", call kanban_complete. Do not kanban_block for review-required and do not kanban_request_review while such a child is waiting.',
].join('\n');

function sessionPromptHead(boardSlug: string, cardId: string): string {
  return `${SESSION_PROTOCOL}\n\nboardSlug: ${boardSlug}\ncardId: ${cardId}\n\n`;
}

describe('buildSessionStartPrompt', () => {
  test('formats full card context deterministically and omits empty optional sections on minimal card', () => {
    const p2 = makeTask('p2', 'done', { title: 'Second Parent' });
    const p1 = makeTask('p1', 'archived', { title: 'First Parent' });
    const full = makeTask('c1', 'ready', {
      title: 'Implement Feature',
      priority: 1,
      parentIds: ['p2', 'p1'],
      description: '  Keep leading/trailing spacing\nLine 2  ',
      comments: [
        {
          author: 'Ann',
          authorKind: 'human',
          text: 'First line\r\nSecond line\nThird line',
          createdAtIso: 'T1',
        },
        { author: 'Bob', authorKind: 'human', text: 'Single line', createdAtIso: 'T2' },
      ],
    });
    const minimal = makeTask('c2', 'ready', {
      title: 'Minimal Task',
      description: '   \n\t  ',
    });
    const dangling = makeTask('c3', 'ready', {
      title: 'Dangling',
      parentIds: ['ghost'],
    });
    const board = boardOf({}, p2, p1, full, minimal, dangling);

    expect(buildSessionStartPrompt(board, full, 'default')).toBe(
      sessionPromptHead('default', 'c1') +
        [
          'Title: Implement Feature\nCard: c1\nPriority: 1\nParents: "Second Parent" (p2), "First Parent" (p1)',
          'Description:\n  Keep leading/trailing spacing\nLine 2  ',
          'Comments:\n- Ann: First line\n  Second line\n  Third line\n- Bob: Single line',
        ].join('\n\n'),
    );

    expect(buildSessionStartPrompt(board, minimal, 'default')).toBe(
      `${sessionPromptHead('default', 'c2')}Title: Minimal Task\nCard: c2`,
    );
    expect(() => buildSessionStartPrompt(board, dangling, 'default')).toThrow(
      'Card not found: ghost',
    );
  });

  test('lists direct children with tool-fetch directive and omits child report bodies', () => {
    const parent = makeTask('p', 'ready', {
      title: 'Parent',
      description: 'Integrate children',
    });
    const openChild = makeTask('c1', 'todo', {
      title: 'Alpha',
      parentIds: ['p'],
      workReport: 'SECRET_OPEN',
    });
    const doneChild = makeTask('c2', 'done', {
      title: 'Beta',
      parentIds: ['p'],
      workReport: 'SECRET_DONE',
    });
    const board = boardOf({}, parent, openChild, doneChild);
    const prompt = buildSessionStartPrompt(board, parent, 'ops');
    expect(prompt).toContain('Children: "Alpha" (c1), "Beta" (c2)');
    expect(prompt).toContain('Child results:');
    expect(prompt).toContain('boardSlug "ops"');
    expect(prompt).toContain('kanban_show');
    expect(prompt).toContain('You MUST obtain each listed child');
    expect(prompt).not.toContain('SECRET_OPEN');
    expect(prompt).not.toContain('SECRET_DONE');
    expect(prompt.indexOf('Children:')).toBeLessThan(prompt.indexOf('Description:'));
  });

  test('omits Children section when the card has no direct children', () => {
    const card = makeTask('solo', 'ready', { title: 'Solo' });
    const prompt = buildSessionStartPrompt(boardOf({}, card), card, 'ops');
    expect(prompt).not.toContain('Children:');
    expect(prompt).not.toContain('Child results:');
  });

  test('always includes protocol, boardSlug, and cardId', () => {
    const card = makeTask('solo', 'ready', { title: 'Solo' });
    const prompt = buildSessionStartPrompt(boardOf({}, card), card, 'fleet');
    expect(prompt.startsWith(SESSION_PROTOCOL)).toBe(true);
    expect(prompt).toContain('kanban_complete');
    expect(prompt).toContain('kanban_request_review');
    expect(prompt).toContain('kanban_block');
    expect(prompt).toContain('kanban_heartbeat');
    expect(prompt).toContain('boardSlug: fleet');
    expect(prompt).toContain('cardId: solo');
    expect(prompt.indexOf('Protocol:')).toBeLessThan(prompt.indexOf('boardSlug: fleet'));
    expect(prompt.indexOf('boardSlug: fleet')).toBeLessThan(prompt.indexOf('Title: Solo'));
  });

  test('includes review, block, and every previous attempt without truncation', () => {
    const longSummary = `attempt-summary-${'x'.repeat(4000)}`;
    const card = makeTask('c1', 'ready', {
      title: 'Retry me',
      reviewSummary: 'Returned: fix the race',
      blockType: 'needs_input',
      blockReason: 'Waiting on the owner',
      runAttempts: [
        {
          startedAtIso: 'T1',
          endedAtIso: 'T2',
          outcome: 'abandoned',
          summary: 'First pass',
        },
        {
          startedAtIso: 'T3',
          endedAtIso: 'T4',
          outcome: 'blocked',
          summary: 'Second pass',
        },
        {
          startedAtIso: 'T5',
          endedAtIso: 'T6',
          outcome: 'completed',
          summary: longSummary,
        },
      ],
    });
    const prompt = buildSessionStartPrompt(boardOf({}, card), card, 'ops');
    const reviewAt = prompt.indexOf('Review summary:\nReturned: fix the race');
    const blockAt = prompt.indexOf(
      'Block:\nblockType: needs_input\nblockReason: Waiting on the owner',
    );
    const attemptsAt = prompt.indexOf('Previous attempts:');
    expect(reviewAt).toBeGreaterThan(prompt.indexOf('Title: Retry me'));
    expect(blockAt).toBeGreaterThan(reviewAt);
    expect(attemptsAt).toBeGreaterThan(blockAt);
    expect(prompt).toContain(
      '1. outcome: abandoned; startedAtIso: T1; endedAtIso: T2; summary: First pass',
    );
    expect(prompt).toContain(
      '2. outcome: blocked; startedAtIso: T3; endedAtIso: T4; summary: Second pass',
    );
    expect(prompt).toContain(
      `3. outcome: completed; startedAtIso: T5; endedAtIso: T6; summary: ${longSummary}`,
    );
    expect(prompt).toContain(longSummary);
  });
});
