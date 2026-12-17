# Card Dependencies Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add acyclic parent-child links (`TaskCard.parentIds`), iterative cycle detection, `done`/`review` open-parent move gates with `todo <-> ready` child cascades, strict store graph persistence, queued link/unlink commands, `section.card-dependencies` UI, and `N/M` tile progress across both panel and page surfaces.

**Architecture:** `src/domain/board.ts` adds `parentIds?: readonly string[]`, `isClosedColumn`, `parentCardsOf`, `openParentsOf`, `childCardsOf`, `childProgressOf` (`{ closed, total }`), iterative frame-stack `findDependencyCycle`, `linkCardParent`, `unlinkCardParent`, and extends `moveCard` directly while all existing domain commands preserve `parentIds`. `src/store/boardRepository.ts` enforces per-task `parentIds` syntax (`Invalid task record: malformed fields`) before board-wide unique-id, dangling-parent, and cycle validation (`Invalid board payload in storage`) while keeping slice-4/6/7 payloads without `parentIds` byte-identical. `src/ui/boardReady.ts` routes `onLinkCardParent` and `onUnlinkCardParent` through the single shared `applyAndSave` queue (`saveBoard(` count stays `1`), `src/ui/cardDependencies.ts` mounts `section.card-dependencies` in view mode only, and `src/ui/surfaceRenderer.ts` + `panel/style.css` render `span.board-card-children` (`N/M`), manage `dependencyBusy`/`dependencyError`/`holdsDrafts`, and enforce source-purity rules.

**Tech Stack:** TypeScript strict (`exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, `noUnusedLocals`, `noUnusedParameters`, `verbatimModuleSyntax`), Bun, `bun:test` with happy-dom, `@openchamber/sdk` (`v2.8.2`) and `@openchamber/sdk/ui`, Biome recommended (`--error-on-warnings`).

## Global Constraints

- Exact error messages:
  - Missing card or missing referenced parent id `pid`: `Card not found: <id>`
  - Self link: `Card cannot depend on itself: <id>`
  - Duplicate parent link: `Parent link already exists: <parentId>`
  - Missing parent link on unlink: `Parent link not found: <parentId>`
  - Duplicate task id in `findDependencyCycle`: `Duplicate card id: <id>`
  - Cycle on `linkCardParent`: ``Dependency cycle detected: ${cycle.map(formatCardRef).join(' -> ')}`` where `formatCardRef(card)` is `"${card.title}" (${card.id})`
  - Open-parent gate on `moveCard` (`'done' | 'review'`): ``Cannot move card to ${columnTitle(columnId)} while direct parents are open: ${open.map(formatCardRef).join(', ')}``
  - Store malformed per-task `parentIds`: `Invalid task record: malformed fields`
  - Store invalid graph (`duplicate id`, `dangling pid`, `cycle`) or invalid in-memory `serializeBoardState` `parentIds`: `Invalid board payload in storage` (never leaking `Duplicate card id` or `Card not found` from `findDependencyCycle`)
  - `Host is not ready` (kept inside `applyAndSave` in `src/ui/boardReady.ts`; unreachable via public `BoardHandlers`); `Board is too large for host storage: <bytes> bytes, limit <limit>`
- Domain & cascade rules: `ChildProgress` uses `{ closed, total }` (never `done` in UI consumers). Only `done` and `archived` count as closed (`CLOSED_COLUMNS` / `isClosedColumn`). `moveCard` gates only `'done'` and `'review'` (`OPEN_PARENT_GATED_COLUMNS`) on direct open parents (`archived`, `ready`, `todo`, `triage`, `blocked`, `running` stay ungated) and cascades direct children (`todo <-> ready`, `updatedAtIso: nowIso`, non-transitive) only when crossing closedness (`!isClosedColumn(old) && isClosedColumn(next)` or inverse, never `done <-> archived`). `linkCardParent` demotes `ready -> todo` only for open parents; `unlinkCardParent` omits `parentIds` when empty and promotes `todo -> ready` only when removing an open parent leaves zero open direct parents. No dependency count or depth limit (`no-unapproved-limits.mdc`); no silent skip or fallback placeholder for dangling `parentId` (`no-implicit-defaults-fallbacks.mdc`). Note: D3a and D4 are decided per goals docs and recorded in `design.md` (`apply.md` documents them as deviations alongside Risk 1 duplicate-id load/save rejection).
- Only `src/ui/boardReady.ts` calls `saveBoard(`, once. `src/ui/cardDependencies.ts` MUST NOT import `src/ui/surfaceRenderer.ts`. Both `src/ui/surfaceRenderer.ts` and `src/ui/cardDependencies.ts` MUST contain zero matches for `/blocked|done|archived/`, `.get(`, `.set(`, `.delete(`, `saveBoard`, and `scrollIntoView`; `src/ui/cardDependencies.ts` MUST contain zero `focus(` calls, and `src/ui/surfaceRenderer.ts` MUST keep `source.split('focus(').length - 1 === 2` (`focusFirstField` and `focusCard` only).
- Every added or modified rule block in `panel/style.css` (including coarse-pointer dependency rules, checked via `declarationsOf` per selector) has zero `--[\w-]+\s*:` custom-property definitions and zero `px` tokens, while existing `:root`, focus outlines, and `#root { padding: 12px; }` stay untouched; NEVER put `/* ... */` directly before an added selector group because `declarationsOf` in `tests/support/panel.ts` splits comma-separated selectors without stripping comments.
- One Shell call = one command (PowerShell, no `&&` / `;` / pipelines); `openspec/goals/**` and `openspec/specs/**` are untouched during Phase C; `tasks.md` items `2.1`/`4.1`/`5.1`/`6.0a`/`6.0b`/`6.1a` and the code blocks below form the authoritative test contract; no commits during intermediate tasks (the only implementation commit runs in Task 7.4).

---

## Group 0: Pre-flight

### Task 0.1: Pre-flight branch, status, and baseline suite check

- [ ] **Step 1:** Run `git branch --show-current` (expect `kanban-08-card-dependencies`).
- [ ] **Step 2:** Run `git log -1 -- openspec/changes/kanban-08-card-dependencies` (expect non-empty output naming the spec commit; empty output = stop and report).
- [ ] **Step 3:** Run `git status --short` (expect only allowed untracked paths `.agents/skills/*`, `.cursor/rules/simple-cli-commands.mdc`, `openspec/changes/archive/2026-12-04-kanban-07-board-filters/.openspec.yaml`, and `openspec/changes/kanban-08-card-dependencies/.openspec.yaml`; stop if any other dirty path exists).
- [ ] **Step 4:** Run `bun test` (expect 0 failures). Tick `0.1` in `tasks.md`.

---

## Group 1: Domain

### Task 1.1a: Domain query, truth table, and cycle detection tests (red)

**Files:**
- Create: `tests/cardDependenciesDomain.test.ts`

**Interfaces:**
- Consumes from `src/domain/index.ts`: `BOARD_COLUMNS`, `type BoardFilters`, `type BoardState`, `type ColumnId`, `type TaskCard`, `createCard`, `updateCard`, `moveCard`, `addComment`, `setCardAssignee`, `clearCardAssignee`, `setUserLabel`, `setBoardFilters`, plus new exports `type LinkCardParentInput`, `type UnlinkCardParentInput`, `type ChildProgress`, `isClosedColumn`, `parentCardsOf`, `openParentsOf`, `childCardsOf`, `childProgressOf`, `findDependencyCycle`, `linkCardParent`, `unlinkCardParent`.

- [ ] **Step 1: Create `tests/cardDependenciesDomain.test.ts` (Part 1)**

```ts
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
```

- [ ] **Step 2: Run Part 1 tests (expect red)**

Run: `bun test tests/cardDependenciesDomain.test.ts` (expect compilation/export failure). Tick `1.1a` in `tasks.md`.

### Task 1.1b: `linkCardParent`, `unlinkCardParent`, and command preservation tests (red)

**Files:**
- Modify: `tests/cardDependenciesDomain.test.ts`

- [ ] **Step 1: Append `linkCardParent`, `unlinkCardParent`, and command preservation suites to `tests/cardDependenciesDomain.test.ts`**

```ts
describe('linkCardParent', () => {
  test('appends parentIds, demotes ready to todo for open parent, keeps closed ready and non-ready columns, preserves sibling and unknown keys', () => {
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
    const others = (['triage', 'todo', 'running', 'blocked', 'review', 'done', 'archived'] as const).map(
      (col) => makeTask(`t-${col}`, col),
    );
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

    const afterOpen = linkCardParent(board, { childId: 'c-ready', parentId: 'p-open', nowIso: NOW_ISO });
    const updatedC = afterOpen.tasks.find((t) => t.id === 'c-ready') as TaskCard & Record<string, unknown>;
    expect(updatedC.columnId).toBe('todo');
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

    const afterDone = linkCardParent(afterOpen, { childId: 'd-ready', parentId: 'p-done', nowIso: NOW_ISO });
    expect(afterDone.tasks.find((t) => t.id === 'd-ready')?.columnId).toBe('ready');
    expect(afterDone.tasks.find((t) => t.id === 'd-ready')?.parentIds).toEqual(['p-done']);

    const afterArch = linkCardParent(afterDone, { childId: 'e-ready', parentId: 'p-arch', nowIso: NOW_ISO });
    expect(afterArch.tasks.find((t) => t.id === 'e-ready')?.columnId).toBe('ready');
    expect(afterArch.tasks.find((t) => t.id === 'e-ready')?.parentIds).toEqual(['p-arch']);

    const tTodoClosed = makeTask('todo-closed', 'todo');
    const withTodoClosed = linkCardParent(
      boardOf({}, pClosedDone, tTodoClosed),
      { childId: 'todo-closed', parentId: 'p-done', nowIso: NOW_ISO },
    );
    expect(withTodoClosed.tasks.find((t) => t.id === 'todo-closed')?.columnId).toBe('todo');
    expect(withTodoClosed.tasks.find((t) => t.id === 'todo-closed')?.parentIds).toEqual(['p-done']);

    let cur = afterArch;
    for (const col of ['triage', 'todo', 'running', 'blocked', 'review', 'done', 'archived'] as const) {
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

    // (1) Missing child (including when childId === parentId)
    runExpect({ childId: 'nope', parentId: 'nope', nowIso: NOW_ISO }, 'Card not found: nope');
    // (2) Self-link on existing card (even when missing self-link)
    runExpect({ childId: 'a', parentId: 'a', nowIso: NOW_ISO }, 'Card cannot depend on itself: a');
    // (3) Missing parent runs before duplicate check (including missing id already listed on child)
    runExpect({ childId: 'a', parentId: 'missing-p', nowIso: NOW_ISO }, 'Card not found: missing-p');
    runExpect({ childId: 'a', parentId: 'ghost', nowIso: NOW_ISO }, 'Card not found: ghost');
    // (4) Duplicate parent before cycle/dangling checks
    runExpect({ childId: 'a', parentId: 'p-dup', nowIso: NOW_ISO }, 'Parent link already exists: p-dup');
    // (5) Cycle beats step (6) pre-existing dangling parent on child
    runExpect(
      { childId: 'a', parentId: 'b', nowIso: NOW_ISO },
      'Dependency cycle detected: "A" (a) -> "B" (b) -> "A" (a)',
    );
    // (6) Pre-existing dangling parent on child throws when no cycle exists
    runExpect({ childId: 'has-ghost', parentId: 'clean', nowIso: NOW_ISO }, 'Card not found: ghost');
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
    expect(() =>
      linkCardParent(base, { childId: 'a', parentId: 'bd', nowIso: NOW_ISO }),
    ).toThrow('Card not found: ghost');
    expect(() =>
      linkCardParent(base, { childId: 'a', parentId: 'bc', nowIso: NOW_ISO }),
    ).toThrow('Dependency cycle detected:');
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
      ...boardOf({ userLabel: 'Ann', filters: { search: 'f' } }, pOpen1, pOpen2, pClosed, c1, c2, c3, c4, c5, cDangling),
      bExtra: 42,
    } as unknown as BoardState;
    const snap = structuredClone(board);

    // 1. Last open parent -> ready + omits parentIds
    const r1 = unlinkCardParent(board, { childId: 'c1', parentId: 'po1', nowIso: NOW_ISO });
    const u1 = r1.tasks.find((t) => t.id === 'c1') as TaskCard & Record<string, unknown>;
    expect(u1.columnId).toBe('ready');
    expect('parentIds' in u1).toBe(false);
    expect(u1.updatedAtIso).toBe(NOW_ISO);
    expect(u1.priority).toBe(1);
    expect(u1.extra).toBe('keep');
    expect(r1.userLabel).toBe('Ann');
    expect(r1.filters).toEqual({ search: 'f' });
    expect((r1 as unknown as Record<string, unknown>).bExtra).toBe(42);
    expect(r1.tasks.find((t) => t.id === 'po1')).toBe(pOpen1);

    // 2. One open parent with closed parent remaining -> ready + keeps closed parent
    const r2 = unlinkCardParent(board, { childId: 'c2', parentId: 'po1', nowIso: NOW_ISO });
    expect(r2.tasks.find((t) => t.id === 'c2')?.columnId).toBe('ready');
    expect(r2.tasks.find((t) => t.id === 'c2')?.parentIds).toEqual(['pc']);

    // 3. One open parent with another open parent remaining -> stays todo
    const r3 = unlinkCardParent(board, { childId: 'c3', parentId: 'po1', nowIso: NOW_ISO });
    expect(r3.tasks.find((t) => t.id === 'c3')?.columnId).toBe('todo');
    expect(r3.tasks.find((t) => t.id === 'c3')?.parentIds).toEqual(['po2']);

    // 4. Already-closed parent on todo child -> stays todo (D4)
    const r4 = unlinkCardParent(board, { childId: 'c4', parentId: 'pc', nowIso: NOW_ISO });
    expect(r4.tasks.find((t) => t.id === 'c4')?.columnId).toBe('todo');
    expect('parentIds' in (r4.tasks.find((t) => t.id === 'c4') ?? {})).toBe(false);
    expect(r4.tasks.find((t) => t.id === 'c4')?.updatedAtIso).toBe(NOW_ISO);

    // 5. Running child removing open parent -> stays running
    const r5 = unlinkCardParent(board, { childId: 'c5', parentId: 'po1', nowIso: NOW_ISO });
    expect(r5.tasks.find((t) => t.id === 'c5')?.columnId).toBe('running');

    // Validation errors & immutability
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

    const created = createCard(board, { id: 'new', title: 'New', columnId: 'todo', nowIso: NOW_ISO });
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
      (b, id) => updateCard(b, { id, title: 'T2', description: 'D', priorityText: '1', nowIso: NOW_ISO }),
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
});
```

- [ ] **Step 2: Run domain tests (expect red)**

Run: `bun test tests/cardDependenciesDomain.test.ts` (expect failures). Tick `1.1b` in `tasks.md`.

### Task 1.1c: Extend `tests/cardMove.test.ts` for open-parent gates and cascades (red)

**Files:**
- Modify: `tests/cardMove.test.ts`

- [ ] **Step 1: Extend `tests/cardMove.test.ts` (keep using local `card(id, col, extra)` — NEVER pass a 6th argument to `seedCard` before Task 3.1)**

1. Rename and extend test `checks the column, the card, the same column` (line 96) to `checks the column, the card, the same column, then open direct parents`:
```ts
    const gated = boardOf(
      card('p', 'todo', { title: 'Parent' }),
      card('a', 'done', { parentIds: ['p'] }),
      card('b', 'todo', { parentIds: ['p'] }),
    );
    expect(() => moveCard(gated, { id: 'a', columnId: 'done', nowIso: MOVE_ISO })).toThrow(
      'Card already in column: done',
    );
    expect(() => moveCard(gated, { id: 'b', columnId: 'done', nowIso: MOVE_ISO })).toThrow(
      'Cannot move card to Done while direct parents are open: "Parent" (p)',
    );
```
2. Append `describe('moveCard dependency gates and cascades', ...)` verifying:
```ts
describe('moveCard dependency gates and cascades', () => {
  test('blocks moves to done and review in parentIds order while allowing closed direct parents with open grandparents', () => {
    const gated = boardOf(
      card('p1', 'todo', { title: 'P1' }),
      card('p2', 'running', { title: 'P2' }),
      card('c', 'todo', { parentIds: ['p1', 'p2'] }),
    );
    expect(() => moveCard(gated, { id: 'c', columnId: 'done', nowIso: MOVE_ISO })).toThrow(
      'Cannot move card to Done while direct parents are open: "P1" (p1), "P2" (p2)',
    );
    expect(() => moveCard(gated, { id: 'c', columnId: 'review', nowIso: MOVE_ISO })).toThrow(
      'Cannot move card to Review while direct parents are open: "P1" (p1), "P2" (p2)',
    );

    for (const closedCol of ['done', 'archived'] as const) {
      const okBoard = boardOf(
        card('g', 'todo', { title: 'Grand' }),
        card('p1', closedCol, { title: 'P1', parentIds: ['g'] }),
        card('c', 'todo', { parentIds: ['p1'] }),
      );
      expect(moveCard(okBoard, { id: 'c', columnId: 'done', nowIso: MOVE_ISO }).tasks[2]?.columnId).toBe('done');
    }
  });

  test('allows moves to archived, ready, todo, triage, blocked, and running even with an open direct parent', () => {
    for (const target of ['archived', 'ready', 'triage', 'blocked', 'running'] as const) {
      const board = boardOf(card('p', 'todo', { title: 'P' }), card('c', 'todo', { parentIds: ['p'] }));
      const snap = structuredClone(board);
      const next = moveCard(board, { id: 'c', columnId: target, nowIso: MOVE_ISO });
      expect(next.tasks[1]?.columnId).toBe(target);
      expect(board).toEqual(snap);
    }
    const fromReady = boardOf(card('p', 'todo'), card('c', 'ready', { parentIds: ['p'] }));
    expect(moveCard(fromReady, { id: 'c', columnId: 'todo', nowIso: MOVE_ISO }).tasks[1]?.columnId).toBe('todo');
  });

  test('cascades direct todo <-> ready transitions on close/reopen without affecting done <-> archived, extra-open todo, or non-todo/ready children, keeping input immutable', () => {
    const closeBoard = boardOf(
      card('p', 'todo'),
      card('p2', 'running'),
      card('cEligible', 'todo', { parentIds: ['p'] }),
      card('cBlocked', 'todo', { parentIds: ['p', 'p2'] }),
      card('cTriage', 'triage', { parentIds: ['p'] }),
      card('grandChild', 'todo', { parentIds: ['cEligible'] }),
      card('unrelated', 'todo'),
    );
    const closeSnap = structuredClone(closeBoard);
    const closed = moveCard(closeBoard, { id: 'p', columnId: 'archived', nowIso: MOVE_ISO });
    expect(closeBoard).toEqual(closeSnap);
    expect(closed.tasks[2]?.columnId).toBe('ready');
    expect(closed.tasks[2]?.updatedAtIso).toBe(MOVE_ISO);
    expect(closed.tasks[3]?.columnId).toBe('todo');
    expect(closed.tasks[4]?.columnId).toBe('triage');
    expect(closed.tasks[5]?.columnId).toBe('todo');
    expect(closed.tasks[3]).toBe(closeBoard.tasks[3]);
    expect(closed.tasks[6]).toBe(closeBoard.tasks[6]);

    const doneToArch = boardOf(card('p', 'done'), card('c', 'todo', { parentIds: ['p'] }));
    expect(moveCard(doneToArch, { id: 'p', columnId: 'archived', nowIso: MOVE_ISO }).tasks[1]?.columnId).toBe('todo');

    const reopenBoard = boardOf(
      card('p', 'done'),
      card('cReady', 'ready', { parentIds: ['p'] }),
      card('cRunning', 'running', { parentIds: ['p'] }),
      card('cTriage', 'triage', { parentIds: ['p'] }),
      card('cDone', 'done', { parentIds: ['p'] }),
    );
    const reopenSnap = structuredClone(reopenBoard);
    const reopened = moveCard(reopenBoard, { id: 'p', columnId: 'todo', nowIso: MOVE_ISO });
    expect(reopenBoard).toEqual(reopenSnap);
    expect(reopened.tasks[1]?.columnId).toBe('todo');
    expect(reopened.tasks[1]?.updatedAtIso).toBe(MOVE_ISO);
    expect(reopened.tasks[2]?.columnId).toBe('running');
    expect(reopened.tasks[3]?.columnId).toBe('triage');
    expect(reopened.tasks[4]?.columnId).toBe('done');
  });

  test('throws Card not found: ghost on dangling parent of moved card or child during close/reopen without mutation', () => {
    const danglingMoved = boardOf(card('c', 'todo', { parentIds: ['ghost'] }));
    const snap1 = structuredClone(danglingMoved);
    expect(() => moveCard(danglingMoved, { id: 'c', columnId: 'done', nowIso: MOVE_ISO })).toThrow('Card not found: ghost');
    expect(danglingMoved).toEqual(snap1);

    const danglingChildOnClose = boardOf(card('p', 'todo'), card('c', 'todo', { parentIds: ['p', 'ghost'] }));
    const snap2 = structuredClone(danglingChildOnClose);
    expect(() => moveCard(danglingChildOnClose, { id: 'p', columnId: 'done', nowIso: MOVE_ISO })).toThrow('Card not found: ghost');
    expect(danglingChildOnClose).toEqual(snap2);

    const danglingChildOnReopen = boardOf(card('p', 'done'), card('c', 'ready', { parentIds: ['p', 'ghost'] }));
    const snap3 = structuredClone(danglingChildOnReopen);
    expect(() => moveCard(danglingChildOnReopen, { id: 'p', columnId: 'todo', nowIso: MOVE_ISO })).toThrow('Card not found: ghost');
    expect(danglingChildOnReopen).toEqual(snap3);
  });
});
```

- [ ] **Step 2: Run `bun test tests/cardMove.test.ts` (expect red)**

Run: `bun test tests/cardMove.test.ts` and observe failures on the new gate/cascade assertions. Tick `1.1c` in `tasks.md`.

### Task 1.2: Implement domain dependency links, cycle detection, and `moveCard` extensions (green)

**Files:**
- Modify: `src/domain/board.ts`
- Modify: `src/domain/index.ts`

**Interfaces:**
- `TaskCard`: add `readonly parentIds?: readonly string[];`
- Exports from `src/domain/board.ts` and `src/domain/index.ts`: `type LinkCardParentInput`, `type UnlinkCardParentInput`, `type ChildProgress`, `isClosedColumn`, `parentCardsOf`, `openParentsOf`, `childCardsOf`, `childProgressOf`, `findDependencyCycle`, `linkCardParent`, `unlinkCardParent`.

- [ ] **Step 1: Update `src/domain/board.ts`**

Add `readonly parentIds?: readonly string[];` on `TaskCard` after `assigneeProjectId`. Add types & helpers:

```ts
export interface LinkCardParentInput {
  readonly childId: string;
  readonly parentId: string;
  readonly nowIso: string;
}

export interface UnlinkCardParentInput {
  readonly childId: string;
  readonly parentId: string;
  readonly nowIso: string;
}

export interface ChildProgress {
  readonly closed: number;
  readonly total: number;
}

const CLOSED_COLUMNS: readonly ColumnId[] = ['done', 'archived'];
const OPEN_PARENT_GATED_COLUMNS: readonly ColumnId[] = ['done', 'review'];
const PARENT_BLOCKED_COLUMN: ColumnId = 'todo';
const PARENT_RELEASED_COLUMN: ColumnId = 'ready';

export function isClosedColumn(columnId: ColumnId): boolean {
  return CLOSED_COLUMNS.includes(columnId);
}

function formatCardRef(card: TaskCard): string {
  return `"${card.title}" (${card.id})`;
}

function withoutParents(card: TaskCard): Omit<TaskCard, 'parentIds'> {
  const { parentIds: _omitted, ...rest } = card;
  return rest;
}

function taskMapById(tasks: readonly TaskCard[], rejectDuplicates: boolean): Map<string, TaskCard> {
  const byId = new Map<string, TaskCard>();
  for (const task of tasks) {
    if (rejectDuplicates && byId.has(task.id)) {
      throw new Error(`Duplicate card id: ${task.id}`);
    }
    if (!byId.has(task.id)) {
      byId.set(task.id, task);
    }
  }
  return byId;
}

function requireTask(byId: Map<string, TaskCard>, id: string): TaskCard {
  const found = byId.get(id);
  if (found === undefined) {
    throw new Error(`Card not found: ${id}`);
  }
  return found;
}

export function parentCardsOf(board: BoardState, cardId: string): TaskCard[] {
  const byId = taskMapById(board.tasks, false);
  const card = requireTask(byId, cardId);
  return (card.parentIds ?? []).map((pid) => requireTask(byId, pid));
}

export function openParentsOf(board: BoardState, cardId: string): TaskCard[] {
  return parentCardsOf(board, cardId).filter((parent) => !isClosedColumn(parent.columnId));
}

export function childCardsOf(board: BoardState, cardId: string): TaskCard[] {
  if (!board.tasks.some((task) => task.id === cardId)) {
    throw new Error(`Card not found: ${cardId}`);
  }
  return board.tasks.filter((task) => task.parentIds?.includes(cardId) ?? false);
}

export function childProgressOf(board: BoardState, cardId: string): ChildProgress {
  const children = childCardsOf(board, cardId);
  let closed = 0;
  for (const child of children) {
    if (isClosedColumn(child.columnId)) {
      closed += 1;
    }
  }
  return { closed, total: children.length };
}

export function findDependencyCycle(tasks: readonly TaskCard[]): TaskCard[] | null {
  const byId = taskMapById(tasks, true);
  // Absent = unvisited, -1 = visited, >= 0 = active stack index while visiting.
  const visitation = new Map<string, number>();

  for (const root of tasks) {
    if (visitation.get(root.id) === -1) {
      continue;
    }
    const stack: Array<{ readonly card: TaskCard; nextIndex: number }> = [{ card: root, nextIndex: 0 }];
    visitation.set(root.id, 0);

    while (stack.length > 0) {
      const top = stack[stack.length - 1];
      if (top === undefined) {
        break;
      }
      const parents = top.card.parentIds ?? [];
      if (top.nextIndex >= parents.length) {
        stack.pop();
        visitation.set(top.card.id, -1);
        continue;
      }
      const pid = parents[top.nextIndex];
      top.nextIndex += 1;
      if (pid === undefined) {
        continue;
      }
      const next = requireTask(byId, pid);
      const state = visitation.get(next.id);
      if (state !== undefined && state >= 0) {
        return [...stack.slice(state).map((frame) => frame.card), next].reverse();
      }
      if (state === undefined) {
        visitation.set(next.id, stack.length);
        stack.push({ card: next, nextIndex: 0 });
      }
    }
  }
  return null;
}

function detectLinkCycle(
  byId: Map<string, TaskCard>,
  child: TaskCard,
  parent: TaskCard,
): TaskCard[] | null {
  const visited = new Set<string>([parent.id]);
  const stack: Array<{ readonly card: TaskCard; nextIndex: number }> = [
    { card: parent, nextIndex: 0 },
  ];

  while (stack.length > 0) {
    const top = stack[stack.length - 1];
    if (top === undefined) {
      break;
    }
    const parents = top.card.parentIds ?? [];
    if (top.nextIndex >= parents.length) {
      stack.pop();
      continue;
    }
    const pid = parents[top.nextIndex];
    top.nextIndex += 1;
    if (pid === undefined) {
      continue;
    }
    if (pid === child.id) {
      return [...stack.map((frame) => frame.card), child].reverse().concat(child);
    }
    const ancestor = requireTask(byId, pid);
    if (!visited.has(ancestor.id)) {
      visited.add(ancestor.id);
      stack.push({ card: ancestor, nextIndex: 0 });
    }
  }
  return null;
}

export function linkCardParent(board: BoardState, input: LinkCardParentInput): BoardState {
  const byId = taskMapById(board.tasks, false);
  const child = requireTask(byId, input.childId);
  if (input.childId === input.parentId) {
    throw new Error(`Card cannot depend on itself: ${input.childId}`);
  }
  const parent = requireTask(byId, input.parentId);
  if (child.parentIds?.includes(input.parentId) ?? false) {
    throw new Error(`Parent link already exists: ${input.parentId}`);
  }
  const cycle = detectLinkCycle(byId, child, parent);
  if (cycle !== null) {
    throw new Error(`Dependency cycle detected: ${cycle.map(formatCardRef).join(' -> ')}`);
  }
  for (const pid of child.parentIds ?? []) {
    requireTask(byId, pid);
  }
  const nextColumnId: ColumnId =
    child.columnId === PARENT_RELEASED_COLUMN && !isClosedColumn(parent.columnId)
      ? PARENT_BLOCKED_COLUMN
      : child.columnId;
  const nextChild: TaskCard = {
    ...child,
    columnId: nextColumnId,
    updatedAtIso: input.nowIso,
    parentIds: [...(child.parentIds ?? []), input.parentId],
  };
  return {
    ...board,
    columns: BOARD_COLUMNS,
    tasks: board.tasks.map((task) => (task.id === input.childId ? nextChild : task)),
  };
}

export function unlinkCardParent(board: BoardState, input: UnlinkCardParentInput): BoardState {
  const byId = taskMapById(board.tasks, false);
  const child = requireTask(byId, input.childId);
  if (!(child.parentIds?.includes(input.parentId) ?? false)) {
    throw new Error(`Parent link not found: ${input.parentId}`);
  }
  const parents = parentCardsOf(board, input.childId);
  const removedParent = requireTask(byId, input.parentId);
  const remainingParents = parents.filter((parent) => parent.id !== input.parentId);
  const remainingIds = (child.parentIds ?? []).filter((pid) => pid !== input.parentId);
  const shouldPromote =
    child.columnId === PARENT_BLOCKED_COLUMN &&
    !isClosedColumn(removedParent.columnId) &&
    remainingParents.every((parent) => isClosedColumn(parent.columnId));
  const nextChild: TaskCard = {
    ...withoutParents(child),
    columnId: shouldPromote ? PARENT_RELEASED_COLUMN : child.columnId,
    updatedAtIso: input.nowIso,
    ...(remainingIds.length === 0 ? {} : { parentIds: remainingIds }),
  };
  return {
    ...board,
    columns: BOARD_COLUMNS,
    tasks: board.tasks.map((task) => (task.id === input.childId ? nextChild : task)),
  };
}
```

And update `moveCard` in `src/domain/board.ts`:

```ts
export function moveCard(board: BoardState, input: MoveCardInput): BoardState {
  if (!BOARD_COLUMNS.some((column) => column.id === input.columnId)) {
    throw new Error(`Unknown column: ${String(input.columnId)}`);
  }
  const index = board.tasks.findIndex((task) => task.id === input.id);
  const old = board.tasks[index];
  if (old === undefined) {
    throw new Error(`Card not found: ${input.id}`);
  }
  if (old.columnId === input.columnId) {
    throw new Error(`Card already in column: ${input.columnId}`);
  }
  if (OPEN_PARENT_GATED_COLUMNS.includes(input.columnId)) {
    const open = openParentsOf(board, input.id);
    if (open.length > 0) {
      throw new Error(
        `Cannot move card to ${columnTitle(input.columnId)} while direct parents are open: ${open.map(formatCardRef).join(', ')}`,
      );
    }
  }
  const next: TaskCard = { ...old, columnId: input.columnId, updatedAtIso: input.nowIso };
  const movedTasks = board.tasks.map((task, position) => (position === index ? next : task));
  const wasClosed = isClosedColumn(old.columnId);
  const willClose = isClosedColumn(input.columnId);
  if (wasClosed === willClose) {
    return { ...board, columns: BOARD_COLUMNS, tasks: movedTasks };
  }
  const movedBoard: BoardState = { ...board, columns: BOARD_COLUMNS, tasks: movedTasks };
  const directChildren = movedTasks.filter(
    (task) => task.id !== input.id && (task.parentIds?.includes(input.id) ?? false),
  );
  // Validate all direct children's parent links before applying any cascaded update.
  for (const child of directChildren) {
    parentCardsOf(movedBoard, child.id);
  }
  const finalTasks = movedTasks.map((task): TaskCard => {
    if (task.id === input.id || !(task.parentIds?.includes(input.id) ?? false)) {
      return task;
    }
    if (!wasClosed && willClose && task.columnId === PARENT_BLOCKED_COLUMN) {
      return openParentsOf(movedBoard, task.id).length === 0
        ? { ...task, columnId: PARENT_RELEASED_COLUMN, updatedAtIso: input.nowIso }
        : task;
    }
    if (wasClosed && !willClose && task.columnId === PARENT_RELEASED_COLUMN) {
      return { ...task, columnId: PARENT_BLOCKED_COLUMN, updatedAtIso: input.nowIso };
    }
    return task;
  });
  return { ...board, columns: BOARD_COLUMNS, tasks: finalTasks };
}
```

- [ ] **Step 2: Export from `src/domain/index.ts`**

Export `type ChildProgress`, `childCardsOf`, `childProgressOf`, `findDependencyCycle`, `isClosedColumn`, `type LinkCardParentInput`, `linkCardParent`, `openParentsOf`, `parentCardsOf`, `type UnlinkCardParentInput`, `unlinkCardParent` in alphabetical order.

- [ ] **Step 3: Verify green + full test suite + typecheck + lint**

1. `bun test tests/cardDependenciesDomain.test.ts` (0 failures)
2. `bun test tests/cardMove.test.ts` (0 failures)
3. `bun test` (0 failures)
4. `bun run typecheck` (exit 0)
5. `bun run lint` (exit 0)
6. Tick `1.2` in `tasks.md`.

---

## Group 2: Store Serialization and Validation

### Task 2.1: Dependency store tests (red)

**Files:**
- Create: `tests/cardDependenciesStore.test.ts`

- [ ] **Step 1: Create `tests/cardDependenciesStore.test.ts` (never pass a 6th argument to `seedCard` before Task 3.1 — use `{ ...seedCard(...), parentIds: [...] }` or inline `TaskCard` objects)**

```ts
import { describe, expect, test } from 'bun:test';
import { GUEST_STORAGE_VALUE_BYTES, type JsonValue } from '@openchamber/sdk';
import { BOARD_COLUMNS, type BoardState, type TaskCard } from '../src/domain/index.ts';
import {
  BOARD_STORAGE_KEY,
  deserializeBoardState,
  loadBoard,
  saveBoard,
  serializeBoardState,
} from '../src/store/index.ts';
import { boardOf, fakeHost, seedCard } from './support/host.ts';

function withParents(task: TaskCard, parentIds: readonly string[]): TaskCard {
  return { ...task, parentIds };
}

describe('card dependency storage persistence and graph integrity', () => {
  test('round-trips parentIds verbatim as canonical last task key, omits empty/absent, keeps slice 4/6/7 byte-identical, and never writes on loadBoard', async () => {
    const pSpace = seedCard(' p ', 'done', 'Spaced Parent');
    const c = withParents(
      seedCard('c', 'todo', 'Child', [{ author: 'Ann', authorKind: 'human', text: 'hi', createdAtIso: 'T0' }], 'proj'),
      [' p '],
    );
    const slice7Payload: JsonValue = {
      columns: BOARD_COLUMNS.map((col) => ({ id: col.id, title: col.title })),
      tasks: [
        {
          id: 's7',
          title: 'Legacy',
          description: '',
          columnId: 'todo',
          createdAtIso: '2026-12-04T00:00:00.000Z',
          updatedAtIso: '2026-12-04T00:00:00.000Z',
          priority: 1,
          comments: [],
          assigneeProjectId: 'proj',
        },
      ],
      userLabel: 'Ann',
      filters: { search: 'Leg', showArchived: true },
    };
    expect(JSON.stringify(serializeBoardState(deserializeBoardState(slice7Payload)))).toBe(
      JSON.stringify(slice7Payload),
    );

    const payload = serializeBoardState(boardOf(pSpace, c)) as { tasks: Array<Record<string, unknown>> };
    const childObj = payload.tasks[1] ?? {};
    expect(Object.keys(childObj)).toEqual([
      'id',
      'title',
      'description',
      'columnId',
      'createdAtIso',
      'updatedAtIso',
      'comments',
      'assigneeProjectId',
      'parentIds',
    ]);
    expect(childObj.parentIds).toEqual([' p ']);

    const fake = fakeHost(new Map([[BOARD_STORAGE_KEY, payload as unknown as JsonValue]]));
    const loaded = await loadBoard(fake.host);
    expect(fake.setCalls).toBe(0);
    expect(loaded.tasks[1]?.parentIds).toEqual([' p ']);
    expect('parentIds' in (loaded.tasks[0] ?? {})).toBe(false);
  });

  test('rejects malformed per-task parentIds before board-level checks with Invalid task record: malformed fields', () => {
    const badEntries: unknown[] = [null, [], {}, [''], ['   '], [12], ['p', 'p'], ['c']];
    for (const bad of badEntries) {
      const raw = {
        columns: BOARD_COLUMNS.map((col) => ({ id: col.id, title: col.title })),
        tasks: [
          { id: 'c', title: 'C', description: '', columnId: 'todo', createdAtIso: 'T0', updatedAtIso: 'T0', parentIds: bad },
          { id: 'c', title: 'Dup', description: '', columnId: 'todo', createdAtIso: 'T0', updatedAtIso: 'T0' },
        ],
        userLabel: 99,
      } as unknown as JsonValue;
      expect(() => deserializeBoardState(raw)).toThrow('Invalid task record: malformed fields');
    }
  });

  test('rejects duplicate ids, dangling parents, and 2/3-node cycles on deserialize and serialize (including oversize) without writing', async () => {
    const rawFrom = (tasks: unknown[]): JsonValue =>
      ({
        columns: BOARD_COLUMNS.map((col) => ({ id: col.id, title: col.title })),
        tasks,
      }) as unknown as JsonValue;
    const baseTask = (id: string, parentIds?: readonly string[]) => ({
      id,
      title: id,
      description: '',
      columnId: 'todo',
      createdAtIso: 'T0',
      updatedAtIso: 'T0',
      ...(parentIds === undefined ? {} : { parentIds }),
    });

    for (const tasks of [
      [baseTask('dup'), baseTask('dup')],
      [baseTask('c', ['ghost'])],
      [baseTask('a', ['b']), baseTask('b', ['a'])],
      [baseTask('a', ['c']), baseTask('b', ['a']), baseTask('c', ['b'])],
    ]) {
      expect(() => deserializeBoardState(rawFrom(tasks))).toThrow('Invalid board payload in storage');
    }

    const emptyParentBoard = boardOf({ ...seedCard('a', 'todo'), parentIds: [] });
    const serialized = serializeBoardState(emptyParentBoard) as { tasks: Array<Record<string, unknown>> };
    expect('parentIds' in (serialized.tasks[0] ?? {})).toBe(false);

    const filler = 'x'.repeat(GUEST_STORAGE_VALUE_BYTES);
    const badInMemory: BoardState[] = [
      boardOf(withParents(seedCard('a', 'todo'), 'bad' as unknown as string[])),
      boardOf(withParents(seedCard('a', 'todo'), [12 as unknown as string])),
      boardOf(withParents(seedCard('a', 'todo'), [''])),
      boardOf(withParents(seedCard('a', 'todo'), ['   '])),
      boardOf(withParents(seedCard('a', 'todo'), ['b', 'b']), seedCard('b', 'todo')),
      boardOf(withParents(seedCard('a', 'todo'), ['a'])),
      boardOf(seedCard('dup', 'todo'), seedCard('dup', 'done')),
      boardOf(withParents(seedCard('a', 'todo'), ['ghost'])),
      boardOf(withParents(seedCard('a', 'todo', filler), ['b']), withParents(seedCard('b', 'todo'), ['a'])),
    ];
    const fake = fakeHost();
    for (const invalid of badInMemory) {
      expect(() => serializeBoardState(invalid)).toThrow('Invalid board payload in storage');
      await expect(saveBoard(fake.host, BOARD_STORAGE_KEY, invalid)).rejects.toThrow(
        'Invalid board payload in storage',
      );
    }
    expect(fake.setCalls).toBe(0);

    const bigValid = boardOf(seedCard('p', 'done', filler), withParents(seedCard('c', 'todo'), ['p']));
    const bigRaw = serializeBoardState(bigValid);
    expect(deserializeBoardState(bigRaw)).toEqual(bigValid);
  });
});
```

- [ ] **Step 2: Run store tests (expect red)**

Run: `bun test tests/cardDependenciesStore.test.ts` and observe failures. Tick `2.1` in `tasks.md`.

### Task 2.2: Implement store `parentIds` parsing, `validateDependencyGraph`, and serialization (green)

**Files:**
- Modify: `src/store/boardRepository.ts`

- [ ] **Step 1: Update `src/store/boardRepository.ts`**

Import `findDependencyCycle` from `'../domain/index.ts'`. Add `parseParentIds`:
```ts
function parseParentIds(raw: unknown, selfId: string, errorMessage: string): string[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error(errorMessage);
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string' || item.trim() === '' || item === selfId || seen.has(item)) {
      throw new Error(errorMessage);
    }
    seen.add(item);
    out.push(item);
  }
  return out;
}
```
Note: `validateDependencyGraph` intentionally makes duplicate `task.id` fail `loadBoard` and `saveBoard` with `'Invalid board payload in storage'` (Risk 1, documented in `apply.md`).

In `parseTaskCard`: if `'parentIds' in raw`, parse via `parseParentIds(raw.parentIds, id, 'Invalid task record: malformed fields')` and spread `...(parentIds === undefined ? {} : { parentIds })` last.

Add `validateDependencyGraph(tasks: readonly TaskCard[]): void`:
```ts
function validateDependencyGraph(tasks: readonly TaskCard[]): void {
  const ids = new Set<string>();
  for (const task of tasks) {
    if (ids.has(task.id)) {
      throw new Error('Invalid board payload in storage');
    }
    ids.add(task.id);
  }
  for (const task of tasks) {
    for (const pid of task.parentIds ?? []) {
      if (!ids.has(pid)) {
        throw new Error('Invalid board payload in storage');
      }
    }
  }
  if (findDependencyCycle(tasks) !== null) {
    throw new Error('Invalid board payload in storage');
  }
}
```
Invoke `validateDependencyGraph(tasks)` in `deserializeBoardState` right after `const tasks = raw.tasks.map((item) => parseTaskCard(item));` and before `userLabel`/`filters`.

In `serializeBoardState`:
- Helper `serializeTaskParentIds(task: TaskCard): readonly string[] | undefined`:
  - If `task.parentIds === undefined`, return `undefined`.
  - If `!Array.isArray(task.parentIds)`, throw `new Error('Invalid board payload in storage')`.
  - If `task.parentIds.length === 0`, return `undefined`.
  - Return `parseParentIds(task.parentIds, task.id, 'Invalid board payload in storage')`.
- Map tasks building `...(parentIds === undefined ? {} : { parentIds: [...parentIds] })` after `assigneeProjectId`.
- Call `validateDependencyGraph(state.tasks)` before returning `JsonValue` (so `saveBoard` checks graph integrity before `GUEST_STORAGE_VALUE_BYTES`).

- [ ] **Step 2: Verify green + full test suite + typecheck + lint**

1. `bun test tests/cardDependenciesStore.test.ts` (0 failures)
2. `bun test` (0 failures)
3. `bun run typecheck` (exit 0)
4. `bun run lint` (exit 0)
5. Tick `2.2` in `tasks.md`.

---

## Group 3: Test Support

### Task 3.1: Extend `tests/support/host.ts` and `tests/support/panel.ts` (staying green)

**Files:**
- Modify: `tests/support/host.ts`
- Modify: `tests/support/panel.ts`

- [ ] **Step 1: Extend `seedCard` in `tests/support/host.ts`**

Add optional 6th positional parameter `parentIds?: readonly string[]`:
```ts
export function seedCard(
  id: string,
  columnId: ColumnId,
  title = id,
  comments?: readonly CardComment[],
  assigneeProjectId?: string,
  parentIds?: readonly string[],
): TaskCard {
  return {
    id,
    title,
    description: '',
    columnId,
    createdAtIso: NOW_ISO,
    updatedAtIso: NOW_ISO,
    ...(comments === undefined || comments.length === 0 ? {} : { comments }),
    ...(assigneeProjectId === undefined ? {} : { assigneeProjectId }),
    ...(parentIds === undefined || parentIds.length === 0 ? {} : { parentIds }),
  };
}
```

- [ ] **Step 2: Update `panelButton`, `panelAllButtons`, and add dependency helpers in `tests/support/panel.ts`**

Exclude `node.closest('section.card-dependencies') === null` in `panelButton` and `panelAllButtons`, and append:
- `dependencySection(root)`
- `parentDependencyItems(root)` / `childDependencyItems(root)`
- `parentDependencyTitles(root)` / `childDependencyTitles(root)`
- `addParentTrigger(root)` / `addParentTriggerText(root)` / `openAddParent(root)` / `addParentOptionLabels(root)` / `pickAddParent(root, parentId)`
- `removeParentButton(root, parentId)` / `removeChildButton(root, childId)`
- `dependencyErrorText(root)`
- `tileChildProgressText(root, cardId)`

(In `pickAddParent(root, parentId)`, read `labelId` from `'section.card-dependencies .card-dependencies-add .oc-sdk-field-label'` to resolve `${uid}-${parentId}` reliably without colliding with `Assignee` or `Filter by assignee` selects.)

- [ ] **Step 3: Format, test, typecheck, and lint**

1. `bun run format`
2. `bun test` (0 failures)
3. `bun run typecheck` (exit 0)
4. `bun run lint` (exit 0)
5. Tick `3.1` in `tasks.md`.

---

## Group 4: Dependency Commands

### Task 4.1: Dependency command tests (red)

**Files:**
- Create: `tests/cardDependenciesCommand.test.ts`

- [ ] **Step 1: Create `tests/cardDependenciesCommand.test.ts`**

```ts
import { beforeAll, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { GUEST_STORAGE_VALUE_BYTES, type JsonValue } from '@openchamber/sdk';
import type { TaskCard } from '../src/domain/index.ts';
import { BOARD_STORAGE_KEY, deserializeBoardState, serializeBoardState } from '../src/store/index.ts';
import { createBoardReady } from '../src/ui/boardReady.ts';
import { installDom, settle } from './support/dom.ts';
import { boardWithFilters, counterDeps, deferred, fakeHost, rendererSpy, seedCard } from './support/host.ts';
import { cardNode, dependencyErrorText, mountBoard, pickAddParent, removeParentButton } from './support/panel.ts';

beforeAll(installDom);

const CMD_ISO = '2026-12-04T07:00:00.000Z';

describe('dependency link and unlink commands', () => {
  test('link and unlink persist once to kanban-flow.board, keep userLabel/filters, transition todo <-> ready, and suppress earlier load', async () => {
    const initial = {
      ...boardWithFilters(
        { search: 'c' },
        seedCard('p', 'todo', 'Parent'),
        seedCard('c', 'ready', 'Child'),
      ),
      userLabel: 'Ann',
    };
    const fake = fakeHost(new Map([[BOARD_STORAGE_KEY, serializeBoardState(initial)]]));
    const spy = rendererSpy();
    const ready = createBoardReady(spy.renderer, { ...counterDeps(), nowIso: () => CMD_ISO });
    await ready(fake.host);

    const pendingLoad = deferred<JsonValue | undefined>();
    fake.nextGet(() => pendingLoad.promise);
    const earlier = ready(fake.host);

    const linked = await spy.handlers().onLinkCardParent('c', 'p');
    expect(linked.userLabel).toBe('Ann');
    expect(linked.filters).toEqual({ search: 'c' });
    expect(linked.tasks[1]?.columnId).toBe('todo');
    expect(linked.tasks[1]?.parentIds).toEqual(['p']);
    expect(fake.sets).toHaveLength(1);
    expect(fake.sets[0]?.key).toBe(BOARD_STORAGE_KEY);
    expect([...fake.store.keys()]).toEqual([BOARD_STORAGE_KEY]);
    expect(fake.deletes).toEqual([]);

    pendingLoad.resolve(serializeBoardState(initial));
    await earlier;
    expect(spy.renders).toHaveLength(1);

    const unlinked = await spy.handlers().onUnlinkCardParent('c', 'p');
    expect(unlinked.tasks[1]?.columnId).toBe('ready');
    expect('parentIds' in (unlinked.tasks[1] ?? {})).toBe(false);
    expect(unlinked.userLabel).toBe('Ann');
    expect(unlinked.filters).toEqual({ search: 'c' });
    expect(fake.sets).toHaveLength(2);
  });

  test('failures leave load token unchanged, write nothing on read/domain/oversize errors, and do not stall queue', async () => {
    const base = {
      columns: deserializeBoardState(serializeBoardState(boardWithFilters({}, seedCard('a', 'todo'), seedCard('p', 'todo')))).columns,
      tasks: [seedCard('a', 'todo'), seedCard('p', 'todo')],
    };
    const mount = async (tasks: TaskCard[]) => {
      const fake = fakeHost(new Map([[BOARD_STORAGE_KEY, serializeBoardState({ ...base, tasks })]]));
      const spy = rendererSpy();
      const ready = createBoardReady(spy.renderer, { ...counterDeps(), nowIso: () => CMD_ISO });
      await ready(fake.host);
      return { fake, spy, ready };
    };

    for (const errCase of [
      { arm: (f: ReturnType<typeof fakeHost>) => f.nextGet(() => Promise.reject(new Error('read fail'))), run: (h: ReturnType<ReturnType<typeof rendererSpy>['handlers']>) => h.onLinkCardParent('a', 'p'), msg: 'read fail', sets: 0 },
      { arm: () => undefined, run: (h: ReturnType<ReturnType<typeof rendererSpy>['handlers']>) => h.onLinkCardParent('a', 'a'), msg: 'Card cannot depend on itself: a', sets: 0 },
      { arm: () => undefined, run: (h: ReturnType<ReturnType<typeof rendererSpy>['handlers']>) => h.onUnlinkCardParent('a', 'p'), msg: 'Parent link not found: p', sets: 0 },
      { arm: (f: ReturnType<typeof fakeHost>) => f.nextSet(() => Promise.reject(new Error('write fail'))), run: (h: ReturnType<ReturnType<typeof rendererSpy>['handlers']>) => h.onLinkCardParent('a', 'p'), msg: 'write fail', sets: 1 },
    ]) {
      const { fake, spy, ready } = await mount([seedCard('a', 'todo'), seedCard('p', 'todo')]);
      const late = deferred<JsonValue | undefined>();
      fake.nextGet(() => late.promise);
      const loadPromise = ready(fake.host);
      errCase.arm(fake);
      await expect(errCase.run(spy.handlers())).rejects.toThrow(errCase.msg);
      expect(fake.setCalls).toBe(errCase.sets);
      late.resolve(serializeBoardState({ ...base, tasks: [seedCard('t', 'triage')] }));
      await loadPromise;
      expect(spy.renders).toHaveLength(2);
    }

    // Oversize check: 1 byte under GUEST_STORAGE_VALUE_BYTES before adding "parentIds":["p"]
    const bytesOf = (title: string) =>
      new TextEncoder().encode(JSON.stringify(serializeBoardState({ ...base, tasks: [seedCard('big', 'todo', title), seedCard('p', 'todo')] }))).length;
    const filler = 'x'.repeat(GUEST_STORAGE_VALUE_BYTES - bytesOf('') - 1);
    const over = await mount([seedCard('big', 'todo', filler), seedCard('p', 'todo')]);
    await expect(over.spy.handlers().onLinkCardParent('big', 'p')).rejects.toThrow(
      new RegExp(`^Board is too large for host storage: \\d+ bytes, limit ${String(GUEST_STORAGE_VALUE_BYTES)}$`),
    );
    expect(over.fake.setCalls).toBe(0);

    // Queue continuation after error
    const q = await mount([seedCard('a', 'todo'), seedCard('p', 'todo')]);
    const p1 = expect(q.spy.handlers().onLinkCardParent('a', 'a')).rejects.toThrow('Card cannot depend on itself: a');
    const p2 = q.spy.handlers().onLinkCardParent('a', 'p');
    const p3 = q.spy.handlers().onCreateCard('todo', 'n');
    await Promise.all([p1, p2, p3]);
    expect(q.fake.setCalls).toBe(2);
  });

  test('cross-surface stale cycle and unlink rejection, panel + page surfaces, and boardReady.ts single saveBoard + Host guard', async () => {
    const initial = boardWithFilters({}, seedCard('x', 'todo', 'X'), seedCard('y', 'todo', 'Y'));
    const fake = fakeHost(new Map([[BOARD_STORAGE_KEY, serializeBoardState(initial)]]));
    const panelSurface = await mountBoard(fake.host, { ...counterDeps(), nowIso: () => CMD_ISO });
    const pageSurface = await mountBoard(fake.host, { ...counterDeps(), nowIso: () => CMD_ISO });

    // Surface 1 links x as parent of y -> stale surface 2 attempts x->y cycle and rejects cleanly
    cardNode(panelSurface.root, 'y').click();
    pickAddParent(panelSurface.root, 'x');
    await settle();
    expect(fake.setCalls).toBe(1);

    cardNode(pageSurface.root, 'x').click();
    pickAddParent(pageSurface.root, 'y');
    await settle();
    expect(fake.setCalls).toBe(1);
    expect(dependencyErrorText(pageSurface.root)).toBe(
      'Dependency cycle detected: "X" (x) -> "Y" (y) -> "X" (x)',
    );

    // Surface 1 unlinks x from y -> stale surface 2 attempts unlink('y', 'x') and rejects with Parent link not found: x
    cardNode(panelSurface.root, 'y').click();
    removeParentButton(panelSurface.root, 'x').click();
    await settle();
    expect(fake.setCalls).toBe(2);

    cardNode(pageSurface.root, 'y').click();
    removeParentButton(pageSurface.root, 'x').click();
    await settle();
    expect(fake.setCalls).toBe(2);
    expect(dependencyErrorText(pageSurface.root)).toBe('Parent link not found: x');

    const readySrc = readFileSync('src/ui/boardReady.ts', 'utf8');
    expect(readySrc.split('saveBoard(').length - 1).toBe(1);
    expect(readySrc).toContain("throw new Error('Host is not ready')");
  });
});
```

- [ ] **Step 2: Run command tests (expect red)**

Run: `bun test tests/cardDependenciesCommand.test.ts` and observe failures. Tick `4.1` in `tasks.md`.

### Task 4.2: Implement `onLinkCardParent`, `onUnlinkCardParent`, and `UNUSED_HANDLERS` (green)

**Files:**
- Modify: `src/ui/surfaceRenderer.ts`
- Modify: `src/ui/boardReady.ts`
- Modify: `tests/support/dom.ts`

- [ ] **Step 1: Add `onLinkCardParent` and `onUnlinkCardParent` to `BoardHandlers` in `src/ui/surfaceRenderer.ts`**

```ts
  onLinkCardParent(childId: string, parentId: string): Promise<BoardState>;
  onUnlinkCardParent(childId: string, parentId: string): Promise<BoardState>;
```

- [ ] **Step 2: Implement both in `src/ui/boardReady.ts` and update `UNUSED_HANDLERS` in `tests/support/dom.ts`**

In `src/ui/boardReady.ts`, import `linkCardParent` and `unlinkCardParent` from `'../domain/index.ts'` and wire:
```ts
    onLinkCardParent: (childId, parentId) =>
      applyAndSave((board) => linkCardParent(board, { childId, parentId, nowIso: deps.nowIso() })),
    onUnlinkCardParent: (childId, parentId) =>
      applyAndSave((board) => unlinkCardParent(board, { childId, parentId, nowIso: deps.nowIso() })),
```
In `tests/support/dom.ts`, add `onLinkCardParent` and `onUnlinkCardParent` rejecting `new Error('unused')` to `UNUSED_HANDLERS`.

- [ ] **Step 3: Verify green + full test suite + typecheck + lint**

1. `bun test tests/cardDependenciesCommand.test.ts` (0 failures)
2. `bun test` (0 failures)
3. `bun run typecheck` (exit 0)
4. `bun run lint` (exit 0)
5. Tick `4.2` in `tasks.md`.

---

## Group 5: Dependency Styles and Purity Guards

### Task 5.1: CSS and `surfaceRenderer.ts` purity tests (red)

**Files:**
- Create: `tests/cardDependenciesStyles.test.ts`

- [ ] **Step 1: Create `tests/cardDependenciesStyles.test.ts`**

```ts
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { declarationsOf } from './support/panel.ts';

function extractMediaBlock(css: string, header: string): string {
  const start = css.indexOf(header);
  if (start === -1) {
    return '';
  }
  const brace = css.indexOf('{', start);
  if (brace === -1) {
    return '';
  }
  let depth = 0;
  for (let i = brace; i < css.length; i += 1) {
    if (css[i] === '{') depth += 1;
    if (css[i] === '}') {
      depth -= 1;
      if (depth === 0) return css.slice(brace + 1, i);
    }
  }
  return '';
}

describe('card dependency styles and surfaceRenderer purity', () => {
  test('panel/style.css defines dependency rules without custom properties or px tokens and preserves #root padding', () => {
    const css = readFileSync('panel/style.css', 'utf8');
    expect(declarationsOf(css, '#root')).toContain('padding: 12px');

    const selectors = [
      '.card-dependencies',
      '.card-dependencies-parents',
      '.card-dependencies-children',
      '.card-dependencies-add',
      '.card-dependencies-title',
      '.card-dependency-item',
      '.card-dependency-title',
      '.card-dependency-status',
      '.card-dependencies-empty',
      '.card-dependencies-error',
      '.board-card-children',
    ];
    for (const sel of selectors) {
      const decls = declarationsOf(css, sel);
      expect(decls.length).toBeGreaterThan(0);
      expect(decls).not.toMatch(/(^|[;{\s])--[\w-]+\s*:/);
      expect(decls).not.toMatch(/\b\d+(?:\.\d+)?px\b/);
    }
    for (const sel of [
      '.card-dependencies',
      '.card-dependencies-parents',
      '.card-dependencies-children',
      '.card-dependencies-add',
      '.card-dependency-item',
      '.card-dependency-title',
      '.card-dependency-status',
      '.card-dependencies-empty',
      '.card-dependencies-error',
    ]) {
      expect(declarationsOf(css, sel)).toMatch(/(^|[;\s])min-width:\s*0;/);
      expect(declarationsOf(css, sel)).toMatch(/(^|[;\s])overflow-wrap:\s*anywhere;/);
    }
    expect(declarationsOf(css, '.card-dependencies-error')).toMatch(/color:\s*var\(--oc-error-text\)/);
    expect(declarationsOf(css, '.board-card-children')).toMatch(/font-variant-numeric:\s*tabular-nums/);

    const coarse = extractMediaBlock(css, '@media (pointer: coarse)');
    expect(declarationsOf(coarse, '.card-dependencies-add .oc-sdk-trigger')).toMatch(/min-height:\s*2\.75rem/);
    expect(declarationsOf(coarse, '.card-dependency-item .oc-sdk-btn')).toMatch(/min-height:\s*2\.75rem/);
  });

  test('src/ui/surfaceRenderer.ts passes dependency source purity checks', () => {
    const src = readFileSync('src/ui/surfaceRenderer.ts', 'utf8');
    for (const forbidden of [/blocked|done|archived/, /\.get\(/, /\.set\(/, /\.delete\(/, /saveBoard/, /scrollIntoView/]) {
      expect(src).not.toMatch(forbidden);
    }
  });
});
```

- [ ] **Step 2: Run style tests (expect CSS red)**

Run: `bun test tests/cardDependenciesStyles.test.ts` and observe failures. Tick `5.1` in `tasks.md`.

### Task 5.2: Add dependency styles to `panel/style.css` (green)

**Files:**
- Modify: `panel/style.css`

- [ ] **Step 1: Update `panel/style.css` cleanly without comments before new selector groups**

1. Add `.card-dependencies-error` to the `color: var(--oc-error-text);` selector rule containing `.card-assignee-error`.
2. Inside `@media (pointer: coarse)`, add a rule (NO `/* ... */` right before it!):
```css
  .card-dependencies-add .oc-sdk-trigger,
  .card-dependency-item .oc-sdk-btn {
    min-height: 2.75rem;
  }
```
3. Append:
```css
.board-card-children {
  font-variant-numeric: tabular-nums;
}

.card-dependencies,
.card-dependencies-parents,
.card-dependencies-children,
.card-dependencies-add {
  display: flex;
  flex-direction: column;
  gap: var(--board-gap);
  min-width: 0;
  overflow-wrap: anywhere;
}

.card-dependencies-title {
  font-size: 0.8125rem;
  font-weight: 600;
}

.card-dependency-item {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--board-gap);
  min-width: 0;
  overflow-wrap: anywhere;
}

.card-dependency-title {
  min-width: 0;
  overflow-wrap: anywhere;
}

.card-dependency-status,
.card-dependencies-empty,
.card-dependencies-error {
  min-width: 0;
  overflow-wrap: anywhere;
}

.card-dependency-status,
.card-dependencies-empty {
  color: var(--oc-muted);
}
```

- [ ] **Step 2: Verify green + full test suite + typecheck + lint**

1. `bun test tests/cardDependenciesStyles.test.ts` (0 failures)
2. `bun test` (0 failures)
3. `bun run typecheck` (exit 0)
4. `bun run lint` (exit 0)
5. Tick `5.2` in `tasks.md`.

---

## Group 6: Dependency UI, Tile Counter, Existing Suites, and Lifecycle

### Task 6.0a: Update `createCard`, `commentPanel`, `assigneePanel`, `assigneePanelCommand`, and `boardPolish` suites (red)

**Files:**
- Modify: `tests/createCard.test.ts`
- Modify: `tests/commentPanel.test.ts`
- Modify: `tests/assigneePanel.test.ts`
- Modify: `tests/assigneePanelCommand.test.ts`
- Modify: `tests/boardPolish.test.ts`

- [ ] **Step 1: Update `tests/createCard.test.ts`**
- Update the six totals in `mounts only the allowed controls`: `26->27`, `27->28`, `27->28`, `28->29`, `28->29` (`showArchived`), `27->28` (`filters.assigneeProjectId`).
- Assert `inside('section.card-dependencies')` equals `['Select card']` for unlinked cases, and add explicit linked case (`seedCard('a', 'todo', 'a', undefined, undefined, ['b'])`, `seedCard('b', 'done')`, followed by `plus(root, 'ready').click(); cardNode(root, 'a').click(); panelButton(root, 'Move to Done').click();`) asserting `28` total buttons and `inside('section.card-dependencies')` equal to `['Remove', 'No other cards']`.
- [ ] **Step 2: Update `tests/commentPanel.test.ts`, `tests/assigneePanel.test.ts`, and `tests/assigneePanelCommand.test.ts`**
- Update view-mode `section.card-detail` child array expectation in `commentPanel.test.ts` and `assigneePanel.test.ts` to `['card-detail-title', 'card-detail-priority', 'card-assignee', 'card-detail-description', 'card-dependencies', 'card-detail-actions', 'card-detail-move', 'card-comments']`.
- Add cross-feature non-blocking checks in `commentPanel.test.ts` (`commentBusy`/`nameBusy`) and `assigneePanelCommand.test.ts` (`assigneeBusy` — NOT `assigneePanel.test.ts`, which uses `UNUSED_HANDLERS`): seed `a` with parent `b` and unlinked `c`, wire recording gated handlers `onLinkCardParent` & `onUnlinkCardParent`, verify `addParentTrigger(root).disabled === false` and `removeParentButton(root, 'b').disabled === false`, invoke `pickAddParent(root, 'c')` (expecting `linkCalls` `[{ cardId: 'a', parentId: 'c' }]`), settle/reject its gate, then click `removeParentButton(root, 'b')` (expecting `unlinkCalls` `[{ cardId: 'a', parentId: 'b' }]`).
- [ ] **Step 3: Update `tests/boardPolish.test.ts`**
- Extend `card footer` tests to cover `['Priority 2', 'App', '1 comment', '1/2']`, `['0/1']` (`title === '0 of 1 children closed'`) for bare card with one `todo` child, and absence of `.board-card-children` when `0` children exist.
- [ ] **Step 4: Run tests (expect red)**

Run: `bun test tests/createCard.test.ts tests/commentPanel.test.ts tests/assigneePanel.test.ts tests/assigneePanelCommand.test.ts tests/boardPolish.test.ts`. Tick `6.0a` in `tasks.md`.

### Task 6.0b: Update `moveButtons`, `movePrompt`, and `moveCommand` tests

**Files:**
- Modify: `tests/moveButtons.test.ts`
- Modify: `tests/movePrompt.test.ts`
- Modify: `tests/moveCommand.test.ts`

- [ ] **Step 1: Update `tests/moveButtons.test.ts`**
Add test seeding `seedCard('a', 'todo', 'a', undefined, undefined, ['b'])` and `seedCard('b', 'todo')`: assert `panelAllButtons(root)` still equals `['Edit', 'Close', 'Choose column']` while `dependencySection(root)` holds `Remove` and disabled `'No other cards'`.
- [ ] **Step 2: Update `tests/movePrompt.test.ts` & `tests/moveCommand.test.ts`**
- `tests/movePrompt.test.ts`: use `mountBoard(fakeHost(new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardOf(seedCard('p1', 'todo', 'P1'), seedCard('c', 'todo', 'Child', undefined, undefined, ['p1'])))]])), counterDeps())` so the real `moveCard` gate produces `Cannot move card to Done while direct parents are open: "P1" (p1)` (via `Move to` -> `Done` + `Move`, `div.card-move-text === 'Move "Child" to Done?'`) and `Review` (via drag-and-drop, `div.card-move-text === 'Could not move "Child" to Review'`) in `div.card-move-error`.
- `tests/moveCommand.test.ts`: extend `failures` entry type with optional `tasks?: TaskCard[]` (`mount(failure.tasks ?? [card('a', 'todo')])`), add `{ name: 'open direct parent', tasks: [seedCard('p', 'todo', 'P'), seedCard('c', 'todo', 'C', undefined, undefined, ['p'])], arm: () => undefined, cardId: 'c', columnId: 'done', message: 'Cannot move card to Done while direct parents are open: "P" (p)', setCalls: 0 }`, and test `onMoveCard('p', 'done')` saves cascaded `todo -> ready` child in one `storage.set` call.
- [ ] **Step 3: Run tests**

Run: `bun test tests/moveButtons.test.ts tests/movePrompt.test.ts tests/moveCommand.test.ts` (observe `moveButtons.test.ts` red; `movePrompt` and `moveCommand` characterization tests green). Tick `6.0b` in `tasks.md`.

### Task 6.1a: Dependency source purity & complete panel UI tests (red)

**Files:**
- Create: `tests/cardDependenciesSource.test.ts`
- Create: `tests/cardDependenciesPanel.test.ts`

- [ ] **Step 1: Create `tests/cardDependenciesSource.test.ts` and full `tests/cardDependenciesPanel.test.ts`**

`tests/cardDependenciesSource.test.ts` asserts:
- `src/ui/cardDependencies.ts` does not import `surfaceRenderer` (`from './surfaceRenderer'`), contains zero matches for `/blocked|done|archived/`, `.get(`, `.set(`, `.delete(`, `saveBoard`, `focus(`, `scrollIntoView`, `startSession`, `openSession`, `listProjects`, `listWorktrees`, `listSessions`.
- `src/ui/surfaceRenderer.ts` keeps `source.split('focus(').length - 1 === 2`.

`tests/cardDependenciesPanel.test.ts` uses an explicit gated harness `{ root, renderer, handlers, linkCalls, unlinkCalls, moveCalls, linkGates, unlinkGates, moveGates, createGates, editGates, commentGates, labelGates }` with `...UNUSED_HANDLERS`, plus `mountBoard` for full-host integration (`panel` and `page`):
- **Part 1 (static & projection)**:
  - `tileChildProgressText(root, id)` renders `<closed>/<total>` (`title="<closed> of <total> children closed"`) after comments when `total > 0` (even on bare card), omits when `0`, counts `done` + `archived` (including filter-hidden & archived children via `board.tasks`), and retains `.board-card-children` across `renderer.setProjects(...)`.
  - View mode mounts `section.card-dependencies` right after `div.card-detail-description` before `div.card-detail-error`/`div.card-detail-actions` (omitted on `Edit`): `Parents` (`'No parents'` or `[data-dependency-id]` items in `parentIds` order with `.card-dependency-title`, `.card-dependency-status` via `columnTitle`, `Remove` `aria-label="Remove parent <title>"`), searchable `Add parent` `mountSelect` (`'Select card'` or disabled `'No other cards'`, `.oc-sdk-option-hint` equal to `` `${columnTitle(card.columnId)} \u00B7 ${card.id}` `` e.g. `'Done \u00B7 b'` distinguishing duplicate titles, excluding self and existing parents while including filter-hidden & `archived` cards), and `Children` / `Children <closed>/<total>` (`'No children'` or `[data-dependency-id]` items in `board.tasks` order with `Remove` `aria-label="Remove child <title>"`).
  - Dangling `renderBoard`: render valid board `[seedCard('p', 'todo'), seedCard('c', 'todo', 'C', undefined, undefined, ['p'])]`, `cardNode(root, 'c').click()`, then `expect(() => renderer.renderBoard(boardOf(seedCard('c', 'todo', 'C', undefined, undefined, ['ghost'])), handlers)).toThrow('Card not found: ghost')`, followed by `expect(panel(root)).toBeNull()`, `expect(root.querySelector('section.card-assignee')).toBeNull()`, `expect(root.querySelector('.card-dependency-item')).toBeNull()`.
- **Part 2 (interactive, async lifecycle, cascades, surfaces, disposal, spies)**:
  - `pickAddParent(root, 'b')` -> `linkCalls` `[{ childId: 'a', parentId: 'b' }]`, disables `addParentTrigger(root)` & all dependency `Remove` buttons while keeping `Edit`, `Close`, `Move to`, `Assignee`, `Unassign`, `Send`/`Save name`, `+` create form, and drag-and-drop enabled; `holdsDrafts` keeps panel open on card click and `Escape` while `dependencyBusy !== null`, whereas `dependencyError` alone allows both.
  - Clicking `removeParentButton(root, 'p1')` calls `onUnlinkCardParent('c', 'p1')` and sets `data-loading="true"` ONLY on that `Remove` button; clicking `removeChildButton(root, 'ch1')` calls `onUnlinkCardParent('ch1', 'c')` and sets `data-loading="true"` ONLY on that button.
  - Rejections (`Dependency cycle detected: "A" (a) -> "B" (b) -> "A" (a)`, `new Error('boom')`, `7`, oversize string) render `dependencyErrorText(root)` (`'boom'` -> `'boom'`, `7` -> `'Failed'`), survive `Edit` (`detail.error` cleared while `dependencyBusy`/`dependencyError` remain across `Cancel`/`Save`) and unrelated `renderBoard`/create paints, preserve `dependencyBusy` on same-board reload, clear on `Close`/card removal/load error/`clear()`/`renderError()` (reopening shows neither busy nor error)/next command/resolve, ignore stale `detailId`, paint saved board over `renderError`, keep open create form & unrelated move prompt, and drop an open `todo`/`ready` move prompt with `promptError === null` when a link/unlink cascade moves the card into that column (setup: reject one direct `onMoveCard` to `todo`/`ready` so `movePrompt(root)` is visible with error, then resolve `linkGates`/`unlinkGates` with cascaded board).
  - `setProjects` preserves `.card-dependencies` DOM reference; `moveCard` close/reopen updates `ready`/`todo` children across columns on the acting surface; two mounted surfaces (`panel` & `page`) on shared `fakeHost` reflect links/cascades with `filters` preserved; SDK handles dispose cleanly and non-popup dependency actions trigger 0 `HTMLElement.prototype.focus` / `scrollIntoView` spy calls (`spyOn(HTMLElement.prototype, 'focus')` before/after non-popup link/unlink and error paints).

- [ ] **Step 2: Run new tests (expect red)**

Run: `bun test tests/cardDependenciesSource.test.ts tests/cardDependenciesPanel.test.ts` and observe failures. Tick `6.1a` in `tasks.md`.

### Task 6.1b: Implement `src/ui/cardDependencies.ts` and `src/ui/surfaceRenderer.ts` dependency UI (green)

**Files:**
- Create: `src/ui/cardDependencies.ts`
- Modify: `src/ui/surfaceRenderer.ts`

- [ ] **Step 1: Create `src/ui/cardDependencies.ts`**

```ts
import { type ButtonHandle, type SelectHandle, mountButton, mountSelect } from '@openchamber/sdk/ui';
import {
  type BoardState,
  childCardsOf,
  childProgressOf,
  columnTitle,
  parentCardsOf,
  type TaskCard,
} from '../domain/index.ts';

export type DependencyBusy =
  | { readonly op: 'link' }
  | { readonly op: 'unlink-parent' | 'unlink-child'; readonly cardId: string }
  | null;

export interface CardDependenciesCallbacks {
  onLink(parentId: string): void;
  onUnlinkParent(parentId: string): void;
  onUnlinkChild(childId: string): void;
}

function divWithClass(className: string, parent: HTMLElement): HTMLElement {
  const node = document.createElement('div');
  node.className = className;
  parent.append(node);
  return node;
}

function spanWithClass(className: string, parent: HTMLElement, text: string): HTMLElement {
  const node = document.createElement('span');
  node.className = className;
  node.textContent = text;
  parent.append(node);
  return node;
}

function mountDependencyList(
  container: HTMLElement,
  emptyText: string,
  items: readonly TaskCard[],
  busy: DependencyBusy,
  kind: 'parent' | 'child',
  onRemove: (cardId: string) => void,
  handles: Array<ButtonHandle | SelectHandle>,
): void {
  if (items.length === 0) {
    divWithClass('card-dependencies-empty', container).textContent = emptyText;
    return;
  }
  const opName = kind === 'parent' ? 'unlink-parent' : 'unlink-child';
  const ariaPrefix = kind === 'parent' ? 'Remove parent ' : 'Remove child ';
  for (const linked of items) {
    const item = divWithClass('card-dependency-item', container);
    item.dataset.dependencyId = linked.id;
    spanWithClass('card-dependency-title', item, linked.title);
    spanWithClass('card-dependency-status', item, columnTitle(linked.columnId));
    handles.push(
      mountButton(item, {
        label: 'Remove',
        loading: busy?.op === opName && busy.cardId === linked.id,
        disabled: busy !== null,
        onClick: () => onRemove(linked.id),
      }),
    );
    item.lastElementChild?.setAttribute('aria-label', `${ariaPrefix}${linked.title}`);
  }
}

export function mountCardDependencies(
  parent: HTMLElement,
  board: BoardState,
  card: TaskCard,
  ui: { readonly busy: DependencyBusy; readonly error: string | undefined },
  callbacks: CardDependenciesCallbacks,
): Array<ButtonHandle | SelectHandle> {
  const parents = parentCardsOf(board, card.id);
  const children = childCardsOf(board, card.id);
  const progress = childProgressOf(board, card.id);
  const handles: Array<ButtonHandle | SelectHandle> = [];

  const section = document.createElement('section');
  section.className = 'card-dependencies';

  const parentsBox = divWithClass('card-dependencies-parents', section);
  divWithClass('card-dependencies-title', parentsBox).textContent = 'Parents';
  mountDependencyList(
    parentsBox,
    'No parents',
    parents,
    ui.busy,
    'parent',
    (parentId) => callbacks.onUnlinkParent(parentId),
    handles,
  );

  const addBox = divWithClass('card-dependencies-add', section);
  const linkedSet = new Set(card.parentIds ?? []);
  const candidates = board.tasks.filter(
    (task) => task.id !== card.id && !linkedSet.has(task.id),
  );
  handles.push(
    mountSelect(addBox, {
      label: 'Add parent',
      searchable: true,
      value: null,
      placeholder: candidates.length > 0 ? 'Select card' : 'No other cards',
      options: candidates.map((task) => ({
        id: task.id,
        label: task.title,
        hint: `${columnTitle(task.columnId)} \u00B7 ${task.id}`,
      })),
      disabled: candidates.length === 0 || ui.busy !== null,
      onChange: (parentId) => callbacks.onLink(parentId),
    }),
  );

  const childrenBox = divWithClass('card-dependencies-children', section);
  divWithClass('card-dependencies-title', childrenBox).textContent =
    progress.total > 0
      ? `Children ${String(progress.closed)}/${String(progress.total)}`
      : 'Children';
  mountDependencyList(
    childrenBox,
    'No children',
    children,
    ui.busy,
    'child',
    (childId) => callbacks.onUnlinkChild(childId),
    handles,
  );

  if (ui.error !== undefined) {
    divWithClass('card-dependencies-error', section).textContent = ui.error;
  }

  parent.append(section);
  return handles;
}
```

- [ ] **Step 2: Wire dependency progress, `DetailState`, `holdsDrafts`, dangling pre-check in `paintDetail`, and `runDependencyCommand` into `src/ui/surfaceRenderer.ts`**

1. Import `childProgressOf` and `parentCardsOf` from `'../domain/index.ts'`, and `type DependencyBusy`, `mountCardDependencies` from `'./cardDependencies.ts'`.
2. Add `dependencyBusy: DependencyBusy;` and `dependencyError: string | undefined;` on `DetailState` (initialized to `null` and `undefined` in `openDetail`).
3. Include `detail.dependencyBusy !== null` inside `holdsDrafts(state, detail)`.
4. Update `paintCard(list, card)` -> `paintCard(list, state, card)` and its call in `paintColumn` -> `this.paintCard(list, state, card)`; update `paintCardMeta(node, card)` -> `paintCardMeta(node, state, card)` and call `this.paintCardMeta(node, state, card)` from `paintCard` and `this.paintCardMeta(meta, state, card)` from `refreshCardMeta`. Inside `paintCardMeta`, extend `facts` element type with `readonly title?: string`, push `{ className: 'board-card-children', text: `${String(progress.closed)}/${String(progress.total)}`, title: `${String(progress.closed)} of ${String(progress.total)} children closed` }` when `progress.total > 0`, and set `span.title = fact.title` when `fact.title !== undefined`.
5. In `paintDetail`: keep existing `this.root.append(panel)` timing, and BEFORE creating `section.card-detail` or any detail-panel controls (`card-assignee` select, dependency, move, or comment handles), run `if (detail.mode === 'view') { parentCardsOf(state, card.id); }` so any dangling `parentId` throws before attaching `section.card-detail` or `section.card-assignee` (`column`/`filter`/`switcher` handles mounted earlier in `paint()` are disposed on the next `removeBoardBody()`).
6. In `paintDetailView`: right after `renderMarkdown(description, ...)`, call:
```ts
    this.handles.push(
      ...mountCardDependencies(
        panel,
        state,
        card,
        { busy: detail.dependencyBusy, error: detail.dependencyError },
        {
          onLink: (parentId) => this.submitLinkParent(parentId),
          onUnlinkParent: (parentId) => this.submitUnlinkParent(parentId),
          onUnlinkChild: (childId) => this.submitUnlinkChild(childId),
        },
      ),
    );
```
7. Add `submitLinkParent`, `submitUnlinkParent`, `submitUnlinkChild`, and `runDependencyCommand`:
```ts
  private submitLinkParent(parentId: string): void {
    this.runDependencyCommand({ op: 'link' }, (handlers, cardId) =>
      handlers.onLinkCardParent(cardId, parentId),
    );
  }

  private submitUnlinkParent(parentId: string): void {
    this.runDependencyCommand({ op: 'unlink-parent', cardId: parentId }, (handlers, cardId) =>
      handlers.onUnlinkCardParent(cardId, parentId),
    );
  }

  private submitUnlinkChild(childId: string): void {
    this.runDependencyCommand({ op: 'unlink-child', cardId: childId }, (handlers, cardId) =>
      handlers.onUnlinkCardParent(childId, cardId),
    );
  }

  private runDependencyCommand(
    busy: Exclude<DependencyBusy, null>,
    call: (handlers: BoardHandlers, cardId: string) => Promise<BoardState>,
  ): void {
    const detail = this.detail;
    const handlers = this.handlers;
    if (
      detail === null ||
      handlers === undefined ||
      detail.mode !== 'view' ||
      detail.dependencyBusy !== null
    ) {
      return;
    }
    const detailId = detail.detailId;
    detail.dependencyBusy = busy;
    detail.dependencyError = undefined;
    this.paint();
    call(handlers, detail.cardId).then(
      (next) => {
        const open = this.detail;
        if (open !== null && open.detailId === detailId) {
          open.dependencyBusy = null;
          open.dependencyError = undefined;
        }
        this.renderBoard(next, handlers);
      },
      (reason: unknown) => {
        const open = this.detail;
        if (open === null || open.detailId !== detailId) {
          return;
        }
        open.dependencyBusy = null;
        open.dependencyError = messageOf(reason);
        this.paint();
      },
    );
  }
```

- [ ] **Step 3: Verify green + full test suite + typecheck + lint**

1. Run targeted suites (`cardDependenciesSource`, `cardDependenciesPanel`, `cardDependenciesStyles`, `createCard`, `commentPanel`, `assigneePanel`, `assigneePanelCommand`, `moveButtons`, `movePrompt`, `moveCommand`, `boardPolish`) -> 0 failures.
2. `bun test` (0 failures)
3. `bun run typecheck` (exit 0)
4. `bun run lint` (exit 0)
5. Tick `6.1b` in `tasks.md`.

---

## Group 7: Full Run, Build, Verification, and Commit

### Task 7.1–7.4: Full check, build, `apply.md`, `verify.md`, validation, and single commit

- [ ] **Step 1:** Run `bun test` (0 failures). Tick `7.1`.
- [ ] **Step 2:** Run `bun run format`, `bun run build`, and `bun run check` as separate single-command Shell calls until exit 0. Tick `7.2`.
- [ ] **Step 3:** Write `apply.md` (recording branch `kanban-08-card-dependencies`, no worktree, red->green summary, manifest unchanged `['sessions']`, D3a/D4 deviations, `7e6970b` spec-sync deviations, Risk 1 duplicate `task.id` load/save rejection by design, open non-installed recommendations, and downstream obligations for slices `9`–`25`) and `verify.md`, run `openspec validate kanban-08-card-dependencies --json` and `openspec validate --all --json` (separate calls), record results, and tick `7.3`.
- [ ] **Step 4:** Tick `7.4`, verify `git ls-files openspec/changes/kanban-08-card-dependencies/.openspec.yaml` is empty, verify `git status --short -- src tests panel` contains ONLY the expected allowlist (`src/domain/{board,index}.ts`, `src/store/boardRepository.ts`, `src/ui/{boardReady,cardDependencies,surfaceRenderer}.ts`, `panel/{style.css,main.js,page.js}`, `tests/cardDependencies{Domain,Store,Command,Styles,Source,Panel}.test.ts`, `tests/{cardMove,createCard,commentPanel,assigneePanel,assigneePanelCommand,boardPolish,moveButtons,movePrompt,moveCommand}.test.ts`, `tests/support/{dom,host,panel}.ts`; stop on any other path), stage `git add -- src tests panel openspec/changes/kanban-08-card-dependencies ':(exclude)openspec/changes/kanban-08-card-dependencies/.openspec.yaml'`, inspect `git diff --cached --name-only` (zero dotfile segments), and commit `feat(kanban-08): add card dependencies, cycles, and parent-child gates`.
