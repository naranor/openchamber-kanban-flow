import { describe, expect, test } from 'bun:test';
import {
  addComment,
  BOARD_COLUMNS,
  type BoardFilters,
  type BoardState,
  type ColumnId,
  cardsInColumn,
  clearCardAssignee,
  columnTitle,
  createCard,
  createEmptyBoard,
  NEW_BOARD_NUDGE_MAX_ATTEMPTS,
  matchesBoardFilters,
  moveCard,
  type SetBoardFiltersInput,
  setBoardFilters,
  setCardAssignee,
  setUserLabel,
  type TaskCard,
  updateCard,
  visibleCardsInColumn,
  visibleColumns,
} from '../src/domain/index.ts';

const NOW_ISO = '2026-12-04T05:00:00.000Z';

function seedTask(
  id: string,
  columnId: ColumnId,
  extra: Partial<TaskCard> & Record<string, unknown> = {},
): TaskCard {
  return {
    id,
    title: `Title ${id}`,
    description: 'Desc',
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

describe('createEmptyBoard and setBoardFilters', () => {
  test('createEmptyBoard omits both filters and userLabel keys', () => {
    const empty = createEmptyBoard();
    expect(empty).toEqual({
      columns: BOARD_COLUMNS,
      tasks: [],
      nudgeMaxAttempts: NEW_BOARD_NUDGE_MAX_ATTEMPTS,
    });
    expect('filters' in empty).toBe(false);
    expect('userLabel' in empty).toBe(false);
  });

  test('patches, preserves keys and tasks ref, canonicalizes order, and omits filters when cleared', () => {
    const t0 = seedTask('a', 'todo');
    const initial = boardOf({ userLabel: 'Ann' }, t0);
    const step1 = setBoardFilters(initial, {
      showArchived: true,
      assigneeProjectId: ' p1 ',
      search: '  Fix ',
    });
    expect(step1.tasks).toBe(initial.tasks);
    expect(step1.userLabel).toBe('Ann');
    expect(step1.columns).toEqual(BOARD_COLUMNS);
    expect(step1.filters).toEqual({
      search: '  Fix ',
      assigneeProjectId: ' p1 ',
      showArchived: true,
    });
    expect(Object.keys(step1.filters ?? {})).toEqual([
      'search',
      'assigneeProjectId',
      'showArchived',
    ]);

    const step2 = setBoardFilters(step1, { search: '' });
    expect(step2.filters).toEqual({ assigneeProjectId: ' p1 ', showArchived: true });
    expect('search' in (step2.filters ?? {})).toBe(false);

    const step3 = setBoardFilters(step2, { assigneeProjectId: null });
    expect(step3.filters).toEqual({ showArchived: true });
    expect('assigneeProjectId' in (step3.filters ?? {})).toBe(false);

    const step4 = setBoardFilters(step3, { showArchived: false });
    expect('filters' in step4).toBe(false);
    expect(step4.tasks).toBe(initial.tasks);
    expect(step4.userLabel).toBe('Ann');

    // Canonicalizes inactive in-memory fields on `{}` patch and preserves unknown keys.
    const dirty = {
      ...boardOf({ filters: { search: '', showArchived: false } as unknown as BoardFilters }, t0),
      extraBoardKey: 'keep',
    } as unknown as BoardState;
    const cleaned = setBoardFilters(dirty, {}) as unknown as BoardState & Record<string, unknown>;
    expect('filters' in cleaned).toBe(false);
    expect(cleaned.extraBoardKey).toBe('keep');
    expect(cleaned.tasks).toBe(dirty.tasks);

    // Keeps whitespace-only search verbatim.
    const ws = setBoardFilters(initial, { search: '   ' });
    expect(ws.filters).toEqual({ search: '   ' });
  });

  test('throws Project id is required on blank assigneeProjectId without mutating', () => {
    const board = boardOf({ filters: { search: 'x' } }, seedTask('a', 'todo'));
    const boardSnap = structuredClone(board);
    for (const blank of ['', '   ', '\t\n']) {
      const input: SetBoardFiltersInput = { assigneeProjectId: blank };
      const inputSnap = structuredClone(input);
      expect(() => setBoardFilters(board, input)).toThrow('Project id is required');
      expect(board).toEqual(boardSnap);
      expect(input).toEqual(inputSnap);
    }

    const corrupted = boardOf({ filters: { assigneeProjectId: '   ' } });
    expect(() => setBoardFilters(corrupted, {})).toThrow('Project id is required');
  });

  test('is idempotent, accepts {}, has no length limit, and stays immutable', () => {
    const board = boardOf(
      { filters: { search: 'a', assigneeProjectId: 'p1', showArchived: true } },
      seedTask('a', 'todo'),
    );
    const boardSnap = structuredClone(board);
    const emptyPatch: SetBoardFiltersInput = {};
    const again = setBoardFilters(setBoardFilters(board, emptyPatch), {
      search: 'a',
      assigneeProjectId: 'p1',
      showArchived: true,
    });
    expect(again.filters).toEqual({
      search: 'a',
      assigneeProjectId: 'p1',
      showArchived: true,
    });
    expect(board).toEqual(boardSnap);

    const huge = 's'.repeat(100_000);
    const withHuge = setBoardFilters(board, { search: huge });
    expect(withHuge.filters?.search).toBe(huge);
    expect(board).toEqual(boardSnap);
  });
});

describe('visibleColumns, columnTitle, matchesBoardFilters, and visibleCardsInColumn', () => {
  test('visibleColumns returns 7 columns by default and 8 when showArchived is true', () => {
    expect(visibleColumns(createEmptyBoard())).toEqual(
      BOARD_COLUMNS.filter((column) => column.id !== 'archived'),
    );
    expect(visibleColumns(boardOf({ filters: { showArchived: true } }))).toEqual(BOARD_COLUMNS);
  });

  test('columnTitle resolves all known columns and throws on unknown id', () => {
    for (const column of BOARD_COLUMNS) {
      expect(columnTitle(column.id)).toBe(column.title);
    }
    expect(columnTitle('archived')).toBe('Archived');
    expect(() => columnTitle('backlog' as unknown as ColumnId)).toThrow('Unknown column: backlog');
  });

  test('matchesBoardFilters matches title and raw Markdown description case-insensitively without comments', () => {
    const card = seedTask('a', 'todo', {
      title: 'Deploy App',
      description: 'Uses **Markdown** token',
      comments: [
        { author: 'Ann', authorKind: 'human', text: 'secret comment', createdAtIso: 'T1' },
      ],
      priority: 1,
    });
    const spaced = seedTask('s', 'todo', { title: 'Has   three spaces', description: '' });

    expect(matchesBoardFilters(card, undefined)).toBe(true);
    expect(matchesBoardFilters(card, { search: 'deploy' })).toBe(true);
    expect(matchesBoardFilters(card, { search: '**markdown**' })).toBe(true);
    expect(matchesBoardFilters(card, { search: 'secret comment' })).toBe(false);
    expect(matchesBoardFilters(card, { search: '   ' })).toBe(false);
    expect(matchesBoardFilters(spaced, { search: '   ' })).toBe(true);
  });

  test('visibleCardsInColumn enforces assignee, archive, search, and exact cardsInColumn ordering', () => {
    const a = seedTask('a', 'todo', { title: 'x', assigneeProjectId: 'p1', priority: 1 });
    const b = seedTask('b', 'todo', { title: 'x', assigneeProjectId: 'p2' });
    const c = seedTask('c', 'todo', { title: 'y' });
    const e = seedTask('e', 'todo', { title: 'x2', assigneeProjectId: 'p1', priority: 2 });
    const d = seedTask('d', 'archived', { title: 'x', assigneeProjectId: 'p1' });
    const tasks = [b, e, a, c, d];

    const byProject = boardOf({ filters: { assigneeProjectId: 'p1' } }, ...tasks);
    expect(visibleCardsInColumn(byProject, 'todo').map((card) => card.id)).toEqual(['a', 'e']);
    expect(visibleCardsInColumn(byProject, 'archived')).toEqual([]);
    expect(cardsInColumn(byProject, 'archived').map((card) => card.id)).toEqual(['d']);

    const withArchivedProject = boardOf(
      { filters: { assigneeProjectId: 'p1', showArchived: true } },
      ...tasks,
    );
    expect(visibleCardsInColumn(withArchivedProject, 'archived').map((card) => card.id)).toEqual([
      'd',
    ]);

    const bySearch = boardOf({ filters: { search: 'x', showArchived: true } }, ...tasks);
    expect(visibleCardsInColumn(bySearch, 'todo').map((card) => card.id)).toEqual(['a', 'e', 'b']);
    expect(visibleCardsInColumn(bySearch, 'archived').map((card) => card.id)).toEqual(['d']);
  });
});

describe('existing commands preserve or omit board.filters', () => {
  test('createCard, updateCard, moveCard, addComment, setUserLabel, setCardAssignee, clearCardAssignee preserve or omit filters', () => {
    const withFilters = boardOf(
      { userLabel: 'Ann', filters: { search: 'x', showArchived: true } },
      seedTask('a', 'todo', { assigneeProjectId: 'p1' }),
    );
    const withoutFilters = boardOf(
      { userLabel: 'Ann' },
      seedTask('a', 'todo', { assigneeProjectId: 'p1' }),
    );

    const commands: Array<(board: BoardState) => BoardState> = [
      (b) => createCard(b, { id: 'c', title: 'C', columnId: 'todo', nowIso: NOW_ISO }),
      (b) =>
        updateCard(b, {
          id: 'a',
          title: 'A2',
          description: 'D',
          priorityText: '1',
          nowIso: NOW_ISO,
        }),
      (b) => moveCard(b, { id: 'a', columnId: 'ready', nowIso: NOW_ISO }),
      (b) => addComment(b, { id: 'a', text: 'Note', nowIso: NOW_ISO }),
      (b) => setUserLabel(b, { label: 'Bob' }),
      (b) => setCardAssignee(b, { id: 'a', projectId: 'p2', nowIso: NOW_ISO }),
      (b) => clearCardAssignee(b, { id: 'a', nowIso: NOW_ISO }),
    ];

    for (const run of commands) {
      expect(run(withFilters).filters).toEqual({ search: 'x', showArchived: true });
      expect('filters' in run(withoutFilters)).toBe(false);
    }
  });
});
