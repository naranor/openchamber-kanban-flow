import { describe, expect, test } from 'bun:test';
import * as domainBarrel from '../src/domain/index.ts';
import {
  addComment,
  BOARD_COLUMNS,
  type BoardFilters,
  type BoardState,
  type ChildProgress,
  type ColumnId,
  childCardsOf,
  childProgressOf,
  clearCardAssignee,
  createCard,
  findDependencyCycle,
  isClosedColumn,
  type LinkCardParentInput,
  linkCardParent,
  moveCard,
  openParentsOf,
  parentCardsOf,
  setBoardFilters,
  setCardAssignee,
  setUserLabel,
  type TaskCard,
  type UnlinkCardParentInput,
  unlinkCardParent,
  updateCard,
} from '../src/domain/index.ts';

const NOW_ISO = '2026-12-04T06:00:00.000Z';

function makeTask(
  id: string,
  columnId: ColumnId,
  extra: Partial<TaskCard> & Record<string, unknown> = {},
): TaskCard {
  return {
    id,
    title: id.toUpperCase(),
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

describe('dependency barrel, isClosedColumn, and graph queries', () => {
  test('barrel exports the complete dependency API', () => {
    expect(typeof domainBarrel.isClosedColumn).toBe('function');
    expect(typeof domainBarrel.openParentsOf).toBe('function');
    expect(typeof domainBarrel.parentCardsOf).toBe('function');
    expect(typeof domainBarrel.childCardsOf).toBe('function');
    expect(typeof domainBarrel.childProgressOf).toBe('function');
    expect(typeof domainBarrel.findDependencyCycle).toBe('function');
    expect(typeof domainBarrel.linkCardParent).toBe('function');
    expect(typeof domainBarrel.unlinkCardParent).toBe('function');
  });

  test('isClosedColumn returns true only for done and archived', () => {
    const expected: Record<ColumnId, boolean> = {
      triage: false,
      todo: false,
      ready: false,
      running: false,
      blocked: false,
      review: false,
      done: true,
      archived: true,
    };
    for (const column of BOARD_COLUMNS) {
      expect(isClosedColumn(column.id)).toBe(expected[column.id]);
    }
  });

  test('query helpers preserve exact ordering, read board.tasks across filters/archived, and throw on missing or dangling ids', () => {
    const pClosed = makeTask('p-closed', 'archived', { title: 'HiddenArchived' });
    const pOpen = makeTask('p-open', 'todo', { title: 'OpenParent' });
    const childA = makeTask('c-a', 'archived', { parentIds: ['p-open', 'p-closed'] });
    const childB = makeTask('c-b', 'done', { parentIds: ['p-open'] });
    const childC = makeTask('c-c', 'todo', { parentIds: ['p-open'] });
    const dangling = makeTask('bad', 'todo', { parentIds: ['p-open', 'ghost'] });
    const board = boardOf(
      { filters: { search: 'nomatch' } },
      pClosed,
      pOpen,
      childC,
      childA,
      childB,
      dangling,
    );

    expect(parentCardsOf(board, 'c-a').map((t) => t.id)).toEqual(['p-open', 'p-closed']);
    expect(openParentsOf(board, 'c-a').map((t) => t.id)).toEqual(['p-open']);
    expect(childCardsOf(board, 'p-open').map((t) => t.id)).toEqual(['c-c', 'c-a', 'c-b', 'bad']);
    const progress: ChildProgress = childProgressOf(board, 'p-open');
    expect(progress).toEqual({ closed: 2, total: 4 });

    expect(() => parentCardsOf(board, 'missing')).toThrow('Card not found: missing');
    expect(() => openParentsOf(board, 'missing')).toThrow('Card not found: missing');
    expect(() => childCardsOf(board, 'missing')).toThrow('Card not found: missing');
    expect(() => childProgressOf(board, 'missing')).toThrow('Card not found: missing');
    expect(() => parentCardsOf(board, 'bad')).toThrow('Card not found: ghost');
    expect(() => openParentsOf(board, 'bad')).toThrow('Card not found: ghost');
  });

  test('findDependencyCycle detects cycles in prerequisite order, handles deep chains without overflow, and rejects duplicates/dangling ids', () => {
    expect(findDependencyCycle([])).toBeNull();

    const dA = makeTask('a', 'todo');
    const dB = makeTask('b', 'todo', { parentIds: ['a'] });
    const dC = makeTask('c', 'todo', { parentIds: ['a'] });
    const dD = makeTask('d', 'todo', { parentIds: ['b', 'c'] });
    expect(findDependencyCycle([dA, dB, dC, dD])).toBeNull();

    const expectSameRefs = (actual: TaskCard[] | null, expected: readonly TaskCard[]) => {
      expect(actual).not.toBeNull();
      expect(actual?.length).toBe(expected.length);
      expected.forEach((node, index) => {
        expect(actual?.[index]).toBe(node);
      });
    };

    const selfLoop = makeTask('a', 'todo', { parentIds: ['a'] });
    expectSameRefs(findDependencyCycle([selfLoop]), [selfLoop, selfLoop]);

    const n2a = makeTask('a', 'todo', { parentIds: ['b'] });
    const n2b = makeTask('b', 'todo', { parentIds: ['a'] });
    expectSameRefs(findDependencyCycle([n2a, n2b]), [n2a, n2b, n2a]);

    const n3a = makeTask('a', 'todo', { parentIds: ['c'] });
    const n3b = makeTask('b', 'todo', { parentIds: ['a'] });
    const n3c = makeTask('c', 'todo', { parentIds: ['b'] });
    expectSameRefs(findDependencyCycle([n3a, n3b, n3c]), [n3a, n3b, n3c, n3a]);

    expect(() => findDependencyCycle([makeTask('dup', 'todo'), makeTask('dup', 'done')])).toThrow(
      'Duplicate card id: dup',
    );
    expect(() => findDependencyCycle([makeTask('a', 'todo', { parentIds: ['ghost'] })])).toThrow(
      'Card not found: ghost',
    );

    // Iterative traversal over 5,000+ nodes without stack overflow or depth limits.
    const deep: TaskCard[] = Array.from({ length: 5_000 }, (_, i) =>
      makeTask(`n-${String(i)}`, 'todo', i === 0 ? {} : { parentIds: [`n-${String(i - 1)}`] }),
    );
    expect(findDependencyCycle(deep)).toBeNull();
    const deepCycle = deep.map((t, i) =>
      i === 0 ? makeTask('n-0', 'todo', { parentIds: ['n-4999'] }) : t,
    );
    const detected = findDependencyCycle(deepCycle);
    expect(detected?.length).toBe(5_001);
    expect(detected?.[0]).toBe(deepCycle[0]);
    expect(detected?.at(-1)).toBe(deepCycle[0]);
  });
});

describe('linkCardParent', () => {
  test('appends parentIds, keeps ready under open parent, keeps closed ready and non-ready columns, preserves sibling and unknown keys', () => {
    const pOpen = makeTask('p-open', 'todo');
    const pClosedDone = makeTask('p-done', 'done');
    const pClosedArch = makeTask('p-arch', 'archived');
    const cReady = makeTask('c-ready', 'ready', {
      priority: 2,
      comments: [{ author: 'Ann', authorKind: 'human', text: 'hi', createdAtIso: 'T0' }],
      assigneeProjectId: 'proj',
      k: 1,
    });
    const dReady = makeTask('d-ready', 'ready');
    const eReady = makeTask('e-ready', 'ready');
    const others = (
      ['triage', 'todo', 'running', 'blocked', 'review', 'done', 'archived'] as const
    ).map((col) => makeTask(`t-${col}`, col));
    const board = {
      ...boardOf(
        { userLabel: 'Ann', filters: { search: 's', showArchived: true } },
        pOpen,
        pClosedDone,
        pClosedArch,
        cReady,
        dReady,
        eReady,
        ...others,
      ),
      extraBoardKey: 'keep',
    } as unknown as BoardState;

    const afterOpen = linkCardParent(board, {
      childId: 'c-ready',
      parentId: 'p-open',
      nowIso: NOW_ISO,
    });
    const updatedC = afterOpen.tasks.find((t) => t.id === 'c-ready') as TaskCard &
      Record<string, unknown>;
    expect(updatedC.columnId).toBe('ready');
    expect(updatedC.parentIds).toEqual(['p-open']);
    expect(updatedC.updatedAtIso).toBe(NOW_ISO);
    expect(updatedC.priority).toBe(2);
    expect(updatedC.comments).toEqual(cReady.comments);
    expect(updatedC.assigneeProjectId).toBe('proj');
    expect(updatedC.k).toBe(1);
    expect(afterOpen.userLabel).toBe('Ann');
    expect(afterOpen.filters).toEqual({ search: 's', showArchived: true });
    expect((afterOpen as unknown as Record<string, unknown>).extraBoardKey).toBe('keep');
    expect(afterOpen.tasks.find((t) => t.id === 'p-open')).toBe(pOpen);

    const afterDone = linkCardParent(afterOpen, {
      childId: 'd-ready',
      parentId: 'p-done',
      nowIso: NOW_ISO,
    });
    expect(afterDone.tasks.find((t) => t.id === 'd-ready')?.columnId).toBe('ready');
    expect(afterDone.tasks.find((t) => t.id === 'd-ready')?.parentIds).toEqual(['p-done']);

    const afterArch = linkCardParent(afterDone, {
      childId: 'e-ready',
      parentId: 'p-arch',
      nowIso: NOW_ISO,
    });
    expect(afterArch.tasks.find((t) => t.id === 'e-ready')?.columnId).toBe('ready');
    expect(afterArch.tasks.find((t) => t.id === 'e-ready')?.parentIds).toEqual(['p-arch']);

    const tTodoClosed = makeTask('todo-closed', 'todo');
    const withTodoClosed = linkCardParent(boardOf({}, pClosedDone, tTodoClosed), {
      childId: 'todo-closed',
      parentId: 'p-done',
      nowIso: NOW_ISO,
    });
    expect(withTodoClosed.tasks.find((t) => t.id === 'todo-closed')?.columnId).toBe('todo');
    expect(withTodoClosed.tasks.find((t) => t.id === 'todo-closed')?.parentIds).toEqual(['p-done']);

    let cur = afterArch;
    for (const col of [
      'triage',
      'todo',
      'running',
      'blocked',
      'review',
      'done',
      'archived',
    ] as const) {
      cur = linkCardParent(cur, { childId: `t-${col}`, parentId: 'p-open', nowIso: NOW_ISO });
      const card = cur.tasks.find((t) => t.id === `t-${col}`);
      expect(card?.columnId).toBe(col);
      expect(card?.parentIds).toEqual(['p-open']);
      expect(card?.updatedAtIso).toBe(NOW_ISO);
    }
  });

  test('enforces exact 6-step validation precedence and immutability', () => {
    const a = makeTask('a', 'todo', { title: 'A', parentIds: ['p-dup', 'ghost'] });
    const pDup = makeTask('p-dup', 'todo', { title: 'Dup' });
    const cycB = makeTask('b', 'todo', { title: 'B', parentIds: ['a'] });
    const danglingPre = makeTask('has-ghost', 'todo', { parentIds: ['ghost'] });
    const clean = makeTask('clean', 'todo');
    const board = boardOf({}, a, pDup, cycB, danglingPre, clean);
    const snap = structuredClone(board);

    const runExpect = (input: LinkCardParentInput, msg: string) => {
      const inputSnap = structuredClone(input);
      expect(() => linkCardParent(board, input)).toThrow(msg);
      expect(board).toEqual(snap);
      expect(input).toEqual(inputSnap);
    };

    runExpect({ childId: 'nope', parentId: 'nope', nowIso: NOW_ISO }, 'Card not found: nope');
    runExpect({ childId: 'a', parentId: 'a', nowIso: NOW_ISO }, 'Card cannot depend on itself: a');
    runExpect(
      { childId: 'a', parentId: 'missing-p', nowIso: NOW_ISO },
      'Card not found: missing-p',
    );
    runExpect({ childId: 'a', parentId: 'ghost', nowIso: NOW_ISO }, 'Card not found: ghost');
    runExpect(
      { childId: 'a', parentId: 'p-dup', nowIso: NOW_ISO },
      'Parent link already exists: p-dup',
    );
    runExpect(
      { childId: 'a', parentId: 'b', nowIso: NOW_ISO },
      'Dependency cycle detected: "A" (a) -> "B" (b) -> "A" (a)',
    );
    runExpect(
      { childId: 'has-ghost', parentId: 'clean', nowIso: NOW_ISO },
      'Card not found: ghost',
    );
  });

  test('reports exact 2-node, 3-node, deterministic diamond cycle paths, and dangling ancestor order', () => {
    const a = makeTask('a', 'todo', { title: 'A' });
    const b = makeTask('b', 'todo', { title: 'B', parentIds: ['a'] });
    const c = makeTask('c', 'todo', { title: 'C', parentIds: ['b'] });
    const dC = makeTask('dc', 'todo', { title: 'DC', parentIds: ['a'] });
    const dD = makeTask('dd', 'todo', { title: 'DD', parentIds: ['b', 'dc'] });
    const branchFirstDangling = makeTask('bd', 'todo', { parentIds: ['ghost', 'a'] });
    const branchCycleFirst = makeTask('bc', 'todo', { parentIds: ['a', 'ghost'] });

    const base = boardOf({}, a, b, c, dC, dD, branchFirstDangling, branchCycleFirst);
    expect(() => linkCardParent(base, { childId: 'a', parentId: 'b', nowIso: NOW_ISO })).toThrow(
      'Dependency cycle detected: "A" (a) -> "B" (b) -> "A" (a)',
    );
    expect(() => linkCardParent(base, { childId: 'a', parentId: 'c', nowIso: NOW_ISO })).toThrow(
      'Dependency cycle detected: "A" (a) -> "B" (b) -> "C" (c) -> "A" (a)',
    );
    expect(() => linkCardParent(base, { childId: 'a', parentId: 'dd', nowIso: NOW_ISO })).toThrow(
      'Dependency cycle detected: "A" (a) -> "B" (b) -> "DD" (dd) -> "A" (a)',
    );
    expect(() => linkCardParent(base, { childId: 'a', parentId: 'bd', nowIso: NOW_ISO })).toThrow(
      'Card not found: ghost',
    );
    expect(() => linkCardParent(base, { childId: 'a', parentId: 'bc', nowIso: NOW_ISO })).toThrow(
      'Dependency cycle detected:',
    );
  });
});

describe('unlinkCardParent and existing command preservation', () => {
  test('unlinkCardParent follows decision matrix and validation order without mutation', () => {
    const pOpen1 = makeTask('po1', 'todo');
    const pOpen2 = makeTask('po2', 'ready');
    const pClosed = makeTask('pc', 'done');
    const c1 = makeTask('c1', 'todo', { parentIds: ['po1'], priority: 1, extra: 'keep' });
    const c2 = makeTask('c2', 'todo', { parentIds: ['po1', 'pc'] });
    const c3 = makeTask('c3', 'todo', { parentIds: ['po1', 'po2'] });
    const c4 = makeTask('c4', 'todo', { parentIds: ['pc'] });
    const c5 = makeTask('c5', 'running', { parentIds: ['po1'] });
    const cDangling = makeTask('cd', 'todo', { parentIds: ['po1', 'ghost'] });
    const board = {
      ...boardOf(
        { userLabel: 'Ann', filters: { search: 'f' } },
        pOpen1,
        pOpen2,
        pClosed,
        c1,
        c2,
        c3,
        c4,
        c5,
        cDangling,
      ),
      bExtra: 42,
    } as unknown as BoardState;
    const snap = structuredClone(board);

    const r1 = unlinkCardParent(board, { childId: 'c1', parentId: 'po1', nowIso: NOW_ISO });
    const u1 = r1.tasks.find((t) => t.id === 'c1') as TaskCard & Record<string, unknown>;
    expect(u1.columnId).toBe('todo');
    expect('parentIds' in u1).toBe(false);
    expect(u1.updatedAtIso).toBe(NOW_ISO);
    expect(u1.priority).toBe(1);
    expect(u1.extra).toBe('keep');
    expect(r1.userLabel).toBe('Ann');
    expect(r1.filters).toEqual({ search: 'f' });
    expect((r1 as unknown as Record<string, unknown>).bExtra).toBe(42);
    expect(r1.tasks.find((t) => t.id === 'po1')).toBe(pOpen1);

    const r2 = unlinkCardParent(board, { childId: 'c2', parentId: 'po1', nowIso: NOW_ISO });
    expect(r2.tasks.find((t) => t.id === 'c2')?.columnId).toBe('todo');
    expect(r2.tasks.find((t) => t.id === 'c2')?.parentIds).toEqual(['pc']);

    const r3 = unlinkCardParent(board, { childId: 'c3', parentId: 'po1', nowIso: NOW_ISO });
    expect(r3.tasks.find((t) => t.id === 'c3')?.columnId).toBe('todo');
    expect(r3.tasks.find((t) => t.id === 'c3')?.parentIds).toEqual(['po2']);

    const r4 = unlinkCardParent(board, { childId: 'c4', parentId: 'pc', nowIso: NOW_ISO });
    expect(r4.tasks.find((t) => t.id === 'c4')?.columnId).toBe('todo');
    expect('parentIds' in (r4.tasks.find((t) => t.id === 'c4') ?? {})).toBe(false);
    expect(r4.tasks.find((t) => t.id === 'c4')?.updatedAtIso).toBe(NOW_ISO);

    const r5 = unlinkCardParent(board, { childId: 'c5', parentId: 'po1', nowIso: NOW_ISO });
    expect(r5.tasks.find((t) => t.id === 'c5')?.columnId).toBe('running');

    const checkErr = (input: UnlinkCardParentInput, msg: string) => {
      const inSnap = structuredClone(input);
      expect(() => unlinkCardParent(board, input)).toThrow(msg);
      expect(board).toEqual(snap);
      expect(input).toEqual(inSnap);
    };
    checkErr({ childId: 'nope', parentId: 'po1', nowIso: NOW_ISO }, 'Card not found: nope');
    checkErr({ childId: 'c1', parentId: 'pc', nowIso: NOW_ISO }, 'Parent link not found: pc');
    checkErr({ childId: 'cd', parentId: 'po1', nowIso: NOW_ISO }, 'Card not found: ghost');
  });

  test('all 8 existing commands preserve parentIds when defined and omit when absent', () => {
    const p = makeTask('p', 'done');
    const withP = makeTask('a', 'todo', { parentIds: ['p'], assigneeProjectId: 'proj' });
    const withoutP = makeTask('b', 'todo', { assigneeProjectId: 'proj' });
    const board = boardOf({ userLabel: 'Ann', filters: { search: 'a' } }, p, withP, withoutP);

    const created = createCard(board, {
      id: 'new',
      title: 'New',
      columnId: 'todo',
      nowIso: NOW_ISO,
    });
    const createdCard = created.tasks.find((t) => t.id === 'new');
    expect(createdCard).toEqual({
      id: 'new',
      title: 'New',
      description: '',
      columnId: 'todo',
      createdAtIso: NOW_ISO,
      updatedAtIso: NOW_ISO,
    });
    expect('parentIds' in (createdCard ?? {})).toBe(false);

    const muts: Array<(b: BoardState, id: string) => BoardState> = [
      (b, id) =>
        updateCard(b, { id, title: 'T2', description: 'D', priorityText: '1', nowIso: NOW_ISO }),
      (b, id) => moveCard(b, { id, columnId: 'ready', nowIso: NOW_ISO }),
      (b, id) => addComment(b, { id, text: 'note', nowIso: NOW_ISO }),
      (b, id) => setCardAssignee(b, { id, projectId: 'p2', nowIso: NOW_ISO }),
      (b, id) => clearCardAssignee(b, { id, nowIso: NOW_ISO }),
      (b) => setUserLabel(b, { label: 'Bob' }),
      (b) => setBoardFilters(b, { search: 'b' }),
    ];

    for (const run of muts) {
      const nextA = run(board, 'a');
      expect(nextA.tasks.find((t) => t.id === 'a')?.parentIds).toEqual(['p']);
      const nextB = run(board, 'b');
      expect('parentIds' in (nextB.tasks.find((t) => t.id === 'b') ?? {})).toBe(false);
    }
  });

  test('linkCardParent and unlinkCardParent preserve assigneeSessionId when defined and omit when absent', () => {
    const pOpen = makeTask('pOpen', 'todo');
    const cWith = makeTask('cWith', 'ready', {
      assigneeProjectId: 'proj-1',
      assigneeSessionId: ' ses-1 ',
    });
    const cWithout = makeTask('cWithout', 'ready');
    const board = boardOf({}, pOpen, cWith, cWithout);

    const linkedWith = linkCardParent(board, {
      childId: 'cWith',
      parentId: 'pOpen',
      nowIso: NOW_ISO,
    });
    expect(linkedWith.tasks.find((t) => t.id === 'cWith')?.columnId).toBe('ready');
    expect(linkedWith.tasks.find((t) => t.id === 'cWith')?.assigneeSessionId).toBe(' ses-1 ');

    const linkedWithout = linkCardParent(board, {
      childId: 'cWithout',
      parentId: 'pOpen',
      nowIso: NOW_ISO,
    });
    expect(
      'assigneeSessionId' in (linkedWithout.tasks.find((t) => t.id === 'cWithout') ?? {}),
    ).toBe(false);

    const unlinkedWith = unlinkCardParent(linkedWith, {
      childId: 'cWith',
      parentId: 'pOpen',
      nowIso: NOW_ISO,
    });
    expect(unlinkedWith.tasks.find((t) => t.id === 'cWith')?.columnId).toBe('ready');
    expect(unlinkedWith.tasks.find((t) => t.id === 'cWith')?.assigneeSessionId).toBe(' ses-1 ');

    const unlinkedWithout = unlinkCardParent(linkedWithout, {
      childId: 'cWithout',
      parentId: 'pOpen',
      nowIso: NOW_ISO,
    });
    expect(
      'assigneeSessionId' in (unlinkedWithout.tasks.find((t) => t.id === 'cWithout') ?? {}),
    ).toBe(false);
  });
});
