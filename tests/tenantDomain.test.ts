import { describe, expect, test } from 'bun:test';
import {
  applyBoardCommand,
  BOARD_COLUMNS,
  type BoardState,
  type ColumnId,
  createCard,
  createEmptyBoard,
  isClosedColumn,
  linkCardParent,
  matchesBoardFilters,
  NO_TENANT_FILTER_OPTION_ID,
  setBoardFilters,
  type TaskCard,
  unlinkCardParent,
  updateCard,
  visibleCardsInColumn,
} from '../src/domain/index.ts';

const NOW = '2026-12-05T12:00:00.000Z';

function seed(id: string, columnId: ColumnId, extra: Partial<TaskCard> = {}): TaskCard {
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

describe('NO_TENANT_FILTER_OPTION_ID', () => {
  test('exports sentinel string', () => {
    expect(NO_TENANT_FILTER_OPTION_ID).toBe('__no_tenant__');
  });
});

describe('setBoardFilters tenant', () => {
  test('empty string alone keeps filters object', () => {
    const next = setBoardFilters(createEmptyBoard(), { tenant: '' });
    expect(next.filters).toEqual({ tenant: '' });
    expect('filters' in next).toBe(true);
  });

  test('null clears tenant and omits filters when alone', () => {
    const withTenant = setBoardFilters(createEmptyBoard(), { tenant: '' });
    const cleared = setBoardFilters(withTenant, { tenant: null });
    expect('filters' in cleared).toBe(false);
  });

  test('sentinel throws reserved', () => {
    expect(() =>
      setBoardFilters(createEmptyBoard(), { tenant: NO_TENANT_FILTER_OPTION_ID }),
    ).toThrow('Tenant label is reserved');
  });

  test('whitespace filter stores verbatim and matches nothing', () => {
    const b = board(seed('a', 'todo'), seed('b', 'todo', { tenant: 'acme' }));
    const filtered = setBoardFilters(b, { tenant: '   ' });
    expect(filtered.filters?.tenant).toBe('   ');
    expect(visibleCardsInColumn(filtered, 'todo')).toEqual([]);
  });

  test('exact match is case-sensitive', () => {
    const card = seed('a', 'todo', { tenant: 'Acme' });
    expect(matchesBoardFilters(card, { tenant: 'acme' })).toBe(false);
    expect(matchesBoardFilters(card, { tenant: 'Acme' })).toBe(true);
  });

  test('empty tenant filter matches cards without tenant', () => {
    const a = seed('a', 'todo');
    const b = seed('b', 'todo', { tenant: 'acme' });
    expect(matchesBoardFilters(a, { tenant: '' })).toBe(true);
    expect(matchesBoardFilters(b, { tenant: '' })).toBe(false);
  });

  test('canonical key order includes tenant last', () => {
    const next = setBoardFilters(createEmptyBoard(), {
      tenant: 'acme',
      showArchived: true,
      search: 'x',
      assigneeProjectId: 'p1',
    });
    expect(Object.keys(next.filters ?? {})).toEqual([
      'search',
      'assigneeProjectId',
      'showArchived',
      'tenant',
    ]);
  });
});

describe('createCard tenant inheritance', () => {
  test('inherits first non-empty parent tenant in pass order', () => {
    const b = board(
      seed('p1', 'todo'),
      seed('p2', 'todo', { tenant: 'acme' }),
      seed('p3', 'todo', { tenant: 'other' }),
    );
    const next = createCard(b, {
      id: 'c',
      title: 'Child',
      columnId: 'todo',
      nowIso: NOW,
      parentIds: ['p1', 'p2', 'p3'],
    });
    const card = next.tasks[0];
    expect(card?.tenant).toBe('acme');
    expect(card?.parentIds).toEqual(['p1', 'p2', 'p3']);
  });

  test('explicit empty overrides inheritance', () => {
    const b = board(seed('p1', 'todo', { tenant: 'acme' }));
    const next = createCard(b, {
      id: 'c',
      title: 'Child',
      columnId: 'todo',
      nowIso: NOW,
      tenant: '',
      parentIds: ['p1'],
    });
    expect('tenant' in (next.tasks[0] ?? {})).toBe(false);
    expect(next.tasks[0]?.parentIds).toEqual(['p1']);
  });

  test('explicit non-empty overrides inheritance', () => {
    const b = board(seed('p1', 'todo', { tenant: 'acme' }));
    const next = createCard(b, {
      id: 'c',
      title: 'Child',
      columnId: 'todo',
      nowIso: NOW,
      tenant: 'other',
      parentIds: ['p1'],
    });
    expect(next.tasks[0]?.tenant).toBe('other');
  });

  test('reserved tenant rejected', () => {
    expect(() =>
      createCard(createEmptyBoard(), {
        id: 'c',
        title: 'X',
        columnId: 'todo',
        nowIso: NOW,
        tenant: NO_TENANT_FILTER_OPTION_ID,
      }),
    ).toThrow('Tenant label is reserved');
  });

  test('missing parent aborts', () => {
    expect(() =>
      createCard(createEmptyBoard(), {
        id: 'c',
        title: 'X',
        columnId: 'todo',
        nowIso: NOW,
        parentIds: ['ghost'],
      }),
    ).toThrow('Card not found: ghost');
  });

  test('self parent rejected', () => {
    expect(() =>
      createCard(createEmptyBoard(), {
        id: 'c1',
        title: 'X',
        columnId: 'todo',
        nowIso: NOW,
        parentIds: ['c1'],
      }),
    ).toThrow('Card cannot depend on itself: c1');
  });

  test('ready with open parent stays ready and events use persisted column', () => {
    const b = board(seed('p1', 'todo', { tenant: 'acme' }));
    expect(isClosedColumn('todo')).toBe(false);
    const outcome = applyBoardCommand(b, {
      type: 'createCard',
      input: {
        id: 'c',
        title: 'Child',
        columnId: 'ready',
        nowIso: NOW,
        parentIds: ['p1'],
      },
    });
    expect(outcome.board.tasks.find((task) => task.id === 'c')?.columnId).toBe('ready');
    expect(outcome.board.tasks.find((task) => task.id === 'c')?.tenant).toBe('acme');
    expect(outcome.events).toHaveLength(1);
    expect(outcome.events[0]).toMatchObject({
      kind: 'card.created',
      cardId: 'c',
      columnId: 'ready',
    });
  });
});

describe('updateCard tenant', () => {
  test('absent key preserves tenant', () => {
    const b = board(seed('a', 'todo', { tenant: 'acme' }));
    const next = updateCard(b, {
      id: 'a',
      title: 'New',
      description: '',
      priorityText: '',
      nowIso: NOW,
    });
    expect(next.tasks[0]?.tenant).toBe('acme');
    expect(next.tasks[0]?.title).toBe('New');
  });

  test('null clears tenant', () => {
    const b = board(seed('a', 'todo', { tenant: 'acme' }));
    const next = updateCard(b, {
      id: 'a',
      title: 'a',
      description: '',
      priorityText: '',
      nowIso: NOW,
      tenant: null,
    });
    expect('tenant' in (next.tasks[0] ?? {})).toBe(false);
  });

  test('reserved rejected', () => {
    const b = board(seed('a', 'todo'));
    expect(() =>
      updateCard(b, {
        id: 'a',
        title: 'a',
        description: '',
        priorityText: '',
        nowIso: NOW,
        tenant: NO_TENANT_FILTER_OPTION_ID,
      }),
    ).toThrow('Tenant label is reserved');
  });

  test('unchanged tenant does not appear in changedFields', () => {
    const b = board(seed('a', 'todo', { tenant: 'acme' }));
    const outcome = applyBoardCommand(b, {
      type: 'updateCard',
      input: {
        id: 'a',
        title: 'a',
        description: '',
        priorityText: '',
        nowIso: NOW,
        tenant: 'acme',
      },
    });
    const event = outcome.events[0];
    expect(event?.kind).toBe('card.updated');
    if (event?.kind === 'card.updated') {
      expect(event.changedFields?.includes('tenant') ?? false).toBe(false);
    }
  });
});

describe('link unlink preserve tenant', () => {
  test('link does not change tenant', () => {
    const b = board(seed('p', 'todo'), seed('c', 'ready', { tenant: 'acme' }));
    const next = linkCardParent(b, { childId: 'c', parentId: 'p', nowIso: NOW });
    const child = next.tasks.find((t) => t.id === 'c');
    expect(child?.tenant).toBe('acme');
    expect(child?.columnId).toBe('ready');
  });

  test('unlink does not change tenant', () => {
    const b = board(seed('p', 'done'), seed('c', 'todo', { tenant: 'acme', parentIds: ['p'] }));
    const next = unlinkCardParent(b, { childId: 'c', parentId: 'p', nowIso: NOW });
    expect(next.tasks.find((t) => t.id === 'c')?.tenant).toBe('acme');
  });
});
