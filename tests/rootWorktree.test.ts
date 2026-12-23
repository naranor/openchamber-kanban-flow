import { describe, expect, test } from 'bun:test';
import {
  applyBoardCommand,
  buildSessionStartPrompt,
  confirmRootWorktreeBinding,
  createCard,
  createCardGraph,
  createEmptyBoard,
  deleteCard,
  linkCardParent,
  ORCHESTRATOR_PROTOCOL,
  resolveRootWorktree,
  startCardSession,
  unlinkCardParent,
  type BoardState,
  type TaskCard,
} from '../src/domain/index.ts';
import { deserializeBoardState, serializeBoardState } from '../src/store/index.ts';
import { boardOf, NOW_ISO, seedCard } from './support/host.ts';

const WT_A = '/wt/root-a';
const WT_B = '/wt/root-b';
const PROJECT = 'proj';

function bound(
  id: string,
  columnId: TaskCard['columnId'],
  directory: string,
  parentIds?: readonly string[],
): TaskCard {
  return {
    ...seedCard(id, columnId, id, undefined, PROJECT, parentIds),
    worktreeRequested: true,
    worktreeDirectory: directory,
    worktreeProjectId: PROJECT,
  };
}

function requested(
  id: string,
  columnId: TaskCard['columnId'],
  parentIds?: readonly string[],
): TaskCard {
  return {
    ...seedCard(id, columnId, id, undefined, PROJECT, parentIds),
    worktreeRequested: true,
  };
}

describe('root worktree resolution', () => {
  test('omitted create request does not mark a worktree or invent a path', () => {
    const created = createCard(createEmptyBoard(), {
      id: 'c1',
      title: 'Docs',
      columnId: 'todo',
      nowIso: NOW_ISO,
    });
    const card = created.tasks[0];
    expect(card?.worktreeRequested).toBeUndefined();
    expect(card?.worktreeDirectory).toBeUndefined();
    expect(resolveRootWorktree(created, 'c1')).toEqual({
      required: false,
      otherDirectories: [],
    });
  });

  test('explicit create request stores the request without a manufactured directory', () => {
    const created = createCard(createEmptyBoard(), {
      id: 'c1',
      title: 'Git work',
      columnId: 'todo',
      nowIso: NOW_ISO,
      worktree: true,
    });
    const card = created.tasks[0];
    expect(card?.worktreeRequested).toBe(true);
    expect(card?.worktreeDirectory).toBeUndefined();
    expect(resolveRootWorktree(created, 'c1')).toEqual({
      required: true,
      ownerCardId: 'c1',
      otherDirectories: [],
    });
  });

  test('graph nodes can request a worktree independently', () => {
    const created = createCardGraph(createEmptyBoard(), {
      nowIso: NOW_ISO,
      ids: [
        { tempId: 'root', cardId: 'root' },
        { tempId: 'docs', cardId: 'docs' },
      ],
      nodes: [
        { tempId: 'root', title: 'Root', columnId: 'todo', worktree: true },
        { tempId: 'docs', title: 'Docs', columnId: 'todo' },
      ],
    });
    expect(created.tasks.find((task) => task.id === 'root')?.worktreeRequested).toBe(true);
    expect(created.tasks.find((task) => task.id === 'docs')?.worktreeRequested).toBeUndefined();
  });

  test('diamond descendants reuse one bound ancestor without allocating another directory', () => {
    const board = boardOf(
      bound('root', 'done', WT_A),
      seedCard('left', 'done', 'left', undefined, PROJECT, ['root']),
      seedCard('right', 'done', 'right', undefined, PROJECT, ['root']),
      seedCard('join', 'ready', 'join', undefined, PROJECT, ['left', 'right']),
    );
    expect(resolveRootWorktree(board, 'join')).toEqual({
      required: true,
      ownerCardId: 'root',
      directory: WT_A,
      otherDirectories: [],
    });
  });

  test('parents with different worktrees use the first parent and list the other path', () => {
    const board = boardOf(
      bound('p1', 'done', WT_A),
      bound('p2', 'done', WT_B),
      seedCard('child', 'ready', 'child', undefined, PROJECT, ['p1', 'p2']),
    );
    expect(resolveRootWorktree(board, 'child')).toEqual({
      required: true,
      ownerCardId: 'p1',
      directory: WT_A,
      otherDirectories: [WT_B],
    });
    const prompt = buildSessionStartPrompt(
      board,
      board.tasks.find((task) => task.id === 'child') ?? seedCard('child', 'ready'),
      'default',
    );
    expect(prompt).toContain(`Working directory: ${WT_A}`);
    expect(prompt).toContain(`Other worktree paths: ${WT_B}`);
  });

  test('non-repository work does not require a worktree', () => {
    const board = boardOf(seedCard('notes', 'ready', 'notes', undefined, PROJECT));
    expect(resolveRootWorktree(board, 'notes').required).toBe(false);
  });

  test('confirm persists only a non-blank host directory on the requesting card', () => {
    const board = boardOf(
      requested('root', 'running'),
      seedCard('child', 'ready', 'child', undefined, PROJECT, ['root']),
    );
    expect(() =>
      confirmRootWorktreeBinding(board, {
        cardId: 'root',
        directory: '   ',
        projectId: PROJECT,
        nowIso: NOW_ISO,
      }),
    ).toThrow('Worktree directory is required');
    const confirmed = confirmRootWorktreeBinding(board, {
      cardId: 'child',
      directory: WT_A,
      projectId: PROJECT,
      nowIso: NOW_ISO,
    });
    expect(confirmed.tasks.find((task) => task.id === 'root')?.worktreeDirectory).toBe(WT_A);
    expect(confirmed.tasks.find((task) => task.id === 'child')?.worktreeDirectory).toBeUndefined();
  });

  test('active unlink of the first parent cannot silently redirect the working copy', () => {
    const board = boardOf(bound('p1', 'done', WT_A), bound('p2', 'done', WT_B), {
      ...seedCard('child', 'running', 'child', undefined, PROJECT, ['p1', 'p2'], 'ses-1'),
      runAttempts: [{ startedAtIso: NOW_ISO, sessionId: 'ses-1' }],
    });
    expect(() =>
      unlinkCardParent(board, { childId: 'child', parentId: 'p1', nowIso: NOW_ISO }),
    ).toThrow('Active attempt cannot change worktree');
  });

  test('link that would change an active first-parent worktree is rejected', () => {
    const board = boardOf(bound('p2', 'done', WT_B), {
      ...seedCard('child', 'running', 'child', undefined, PROJECT, undefined, 'ses-1'),
      runAttempts: [{ startedAtIso: NOW_ISO, sessionId: 'ses-1' }],
    });
    expect(() =>
      linkCardParent(board, { childId: 'child', parentId: 'p2', nowIso: NOW_ISO }),
    ).toThrow('Active attempt cannot change worktree');
  });

  test('persisted binding survives reload and is not invented for old documents', () => {
    const current = boardOf(bound('root', 'todo', WT_A));
    const restored = deserializeBoardState(serializeBoardState(current));
    expect(restored.tasks[0]?.worktreeRequested).toBe(true);
    expect(restored.tasks[0]?.worktreeDirectory).toBe(WT_A);
    expect(restored.tasks[0]?.worktreeProjectId).toBe(PROJECT);
    const old = deserializeBoardState(serializeBoardState(boardOf(seedCard('plain', 'todo'))));
    expect(old.tasks[0]?.worktreeRequested).toBeUndefined();
    expect(old.tasks[0]?.worktreeDirectory).toBeUndefined();
    expect('worktreeDirectory' in (old.tasks[0] ?? {})).toBe(false);
  });

  test('deleting a bound owner while a descendant still uses it is rejected', () => {
    const board = boardOf(
      bound('root', 'done', WT_A),
      seedCard('child', 'ready', 'child', undefined, PROJECT, ['root']),
    );
    expect(() => deleteCard(board, [], { id: 'root', nowIso: NOW_ISO })).toThrow(
      'Worktree binding would be orphaned',
    );
  });

  test('orchestrator protocol requires an explicit worktree decision at create', () => {
    expect(ORCHESTRATOR_PROTOCOL).toContain('worktree');
    expect(ORCHESTRATOR_PROTOCOL).toContain('kanban_create');
  });

  test('manual start without a confirmed returned directory cannot attach a required binding', () => {
    const board = boardOf(bound('root', 'ready', WT_A));
    expect(() =>
      startCardSession(board, {
        id: 'root',
        projectId: PROJECT,
        sessionId: 'ses-1',
        nowIso: NOW_ISO,
      }),
    ).toThrow('Worktree directory is required');
    const started = startCardSession(board, {
      id: 'root',
      projectId: PROJECT,
      sessionId: 'ses-1',
      nowIso: NOW_ISO,
      directory: WT_A,
    });
    expect(started.tasks[0]?.assigneeSessionId).toBe('ses-1');
  });

  test('graph command rechecks worktree routing after the final links', () => {
    const before: BoardState = boardOf(bound('p1', 'done', WT_A), bound('p2', 'done', WT_B), {
      ...seedCard('child', 'running', 'child', undefined, PROJECT, ['p1'], 'ses-1'),
      runAttempts: [{ startedAtIso: NOW_ISO, sessionId: 'ses-1' }],
    });
    expect(() =>
      applyBoardCommand(before, {
        type: 'unlinkCardParent',
        input: { childId: 'child', parentId: 'p1', nowIso: NOW_ISO },
      }),
    ).toThrow('Active attempt cannot change worktree');
  });
});
