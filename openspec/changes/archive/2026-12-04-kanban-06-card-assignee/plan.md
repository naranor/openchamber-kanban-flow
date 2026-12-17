# Card Project Assignee Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let collaborators assign or unassign a registered OpenChamber project on any card from the view mode of the card detail panel on both the rail panel and full-screen page, backed by live `HostClient.onProjects` updates and persisted under `kanban-flow.board`.

**Architecture:** `src/domain/board.ts` adds optional `assigneeProjectId?: string` to `TaskCard`, `SetCardAssigneeInput`, `ClearCardAssigneeInput`, `setCardAssignee`, and `clearCardAssignee` (with `withoutAssignee`). `src/store/boardRepository.ts` persists and validates optional `assigneeProjectId` canonically with slice 4/5 backward compatibility. `src/host/projects.ts` wraps `host.onProjects` into `subscribeHostProjects` and `ProjectsState` (backed by `"sessions"` capability in `package.json`), `src/ui/boardReady.ts` wires the subscription and `onSetCardAssignee`/`onClearCardAssignee` via `applyAndSave`, and `src/ui/surfaceRenderer.ts` + `panel/style.css` render `section.card-assignee` using `@openchamber/sdk/ui` `mountSelect` + `Unassign` with in-place `setProjects` sync.

**Tech Stack:** TypeScript strict (`exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, `noUnusedLocals`, `noUnusedParameters`, `verbatimModuleSyntax`), Bun, `bun:test` with happy-dom, `@openchamber/sdk` (`v2.8.2`) and `@openchamber/sdk/ui`, Biome recommended (`--error-on-warnings`).

## Global Constraints

- Exact error messages: `Project id is required`, `Card not found: <id>`, `Failed to load projects` (`PROJECTS_LOAD_ERROR_MESSAGE`), `Invalid task record: expected object`, `Invalid task record: malformed fields`, `Invalid board payload in storage`, `Host is not ready`, `Board is too large for host storage: <bytes> bytes, limit <limit>`.
- `setCardAssignee` validates `input.projectId.trim() === ''` before missing `input.id`, stores `input.projectId` verbatim without trimming, updates `updatedAtIso`, and preserves `columnId`, `priority`, `comments` reference, `board.userLabel`, and all unknown keys. `clearCardAssignee` removes only `assigneeProjectId` via `withoutAssignee`, updates `updatedAtIso`, preserves all other keys and `board.userLabel`, and succeeds idempotently on already unassigned cards. Both work across all eight columns (`archived` included) with no length limit.
- Only `src/ui/boardReady.ts` calls `saveBoard(`, exactly once, with zero `randomUUID` or `toISOString`. `src/panel.ts`, `src/page.ts`, and `src/ui/surfaceRenderer.ts` contain none of `saveBoard`, `.get(`, `.set(`, or `.delete(`.
- `src/ui/surfaceRenderer.ts` imports `ProjectsState` via `import type` from `../host/projects.ts` (never `../host/index.ts`), `src/ui/boardReady.ts` imports `subscribeHostProjects` from `../host/projects.ts` (never `../host/index.ts`), and `src/ui/surfaceRenderer.ts` keeps zero occurrences of `focus(`, `scrollIntoView`, `.get(`, `.set(`, `.delete(`, `saveBoard`, and case-sensitive `/blocked|done|archived/` (code, strings, and comments included).
- `src/` contains no call to `startSession`, `openSession`, `listProjects`, `listWorktrees`, or `listSessions`, and `src/host/projects.ts` uses no `typeof host.onProjects` guard.
- No unapproved limits (no project-count cap, no `projectId` cap, no retry loop on `onProjects`), no implicit defaults or fallbacks, no `biome-ignore`, no `@ts-ignore`, no `@ts-expect-error`, no `any`, no config weakening, and no `--no-verify`.
- Typecheck and lint checkpoints run via separate single-command PowerShell Shell calls after `1.2`, `2.2`, `5.2`, `6.3`, `6.4a`, `6.4b`, and `6.4c` (`bun run lint` also after `4.2`). `bun run typecheck` stays knowingly red only between `3.1` and `5.2` (while `BoardHandlers` and `SurfaceRenderer.setProjects` are not yet added).
- Always write tests first and observe expected failures before implementing (for `1.1` and `4.1`, an export/import-resolution failure of the test file counts as the red run; `source-reading` guards that already pass on untouched code stay green). Tick `- [ ]` in `openspec/changes/kanban-06-card-assignee/tasks.md` once each test-authoring, helper, or implementation step passes; commit only at `7.4` on branch `kanban-06-card-assignee` (no git worktree).
- One Shell call = one command (PowerShell, no `&&` / `;` / pipelines); every command in this plan is run as a separate Shell call. `openspec/goals/**` and `openspec/specs/**` are not edited by implementation steps.

---

## Group 0: Pre-flight

### Task 0.1: Pre-flight branch, status, and baseline suite check

- [ ] **Step 1:** Run `git branch --show-current` (expect `kanban-06-card-assignee`).
- [ ] **Step 2:** Run `git status --short` (expect no modified or staged tracked files; untracked dotfiles such as `.cursor/rules/simple-cli-commands.mdc` are ignored and never staged).
- [ ] **Step 3:** Run `bun test` (expect 0 failures). Tick `0.1` in `tasks.md`.

---

## Group 1: Domain

### Task 1.1: Domain assignee tests (red)

**Files:**
- Create: `tests/cardAssigneeDomain.test.ts`

**Interfaces:**
- Consumes: `BOARD_COLUMNS`, `type BoardState`, `type ColumnId`, `type TaskCard`, `createCard`, `createEmptyBoard`, `moveCard`, `updateCard`, `addComment`, plus new exports `type ClearCardAssigneeInput`, `type SetCardAssigneeInput`, `clearCardAssignee`, `setCardAssignee` from `src/domain/index.ts`.
- Produces: behavioral unit tests covering all `Domain card assignee functions` scenarios.

- [ ] **Step 1: Create `tests/cardAssigneeDomain.test.ts`**

```ts
import { describe, expect, test } from 'bun:test';
import {
  addComment,
  BOARD_COLUMNS,
  type BoardState,
  type ClearCardAssigneeInput,
  type ColumnId,
  clearCardAssignee,
  createCard,
  createEmptyBoard,
  moveCard,
  type SetCardAssigneeInput,
  setCardAssignee,
  type TaskCard,
  updateCard,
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
    ...extra,
  } as unknown as TaskCard;
}

function boardOf(userLabel: string | undefined, ...tasks: TaskCard[]): BoardState {
  return userLabel === undefined
    ? { columns: BOARD_COLUMNS, tasks }
    : { columns: BOARD_COLUMNS, tasks, userLabel };
}

describe('setCardAssignee', () => {
  test('stores projectId verbatim, updates timestamp, and preserves keys and references', () => {
    const comments = [
      { author: 'Ann', authorKind: 'human' as const, text: 'Hi', createdAtIso: 'T1' },
    ];
    const t0 = seedTask('a', 'todo');
    const t1 = seedTask('b', 'todo', { priority: 2, comments, futureKey: 'x' });
    const t2 = seedTask('c', 'ready');
    const input: SetCardAssigneeInput = { id: 'b', projectId: ' proj-1 ', nowIso: NOW_ISO };

    const next = setCardAssignee(boardOf('Ann', t0, t1, t2), input);
    const updated = next.tasks[1] as unknown as TaskCard & Record<string, unknown>;

    expect(next.tasks).toHaveLength(3);
    expect(next.tasks[0]).toBe(t0);
    expect(next.tasks[2]).toBe(t2);
    expect(updated.assigneeProjectId).toBe(' proj-1 ');
    expect(updated.updatedAtIso).toBe(NOW_ISO);
    expect(updated.columnId).toBe('todo');
    expect(updated.createdAtIso).toBe(t1.createdAtIso);
    expect(updated.title).toBe(t1.title);
    expect(updated.description).toBe(t1.description);
    expect(updated.priority).toBe(2);
    expect(updated.comments).toBe(comments);
    expect(updated.futureKey).toBe('x');
    expect(next.columns).toEqual(BOARD_COLUMNS);
    expect(next.userLabel).toBe('Ann');
  });

  test('preserves omitted userLabel when undefined', () => {
    const next = setCardAssignee(boardOf(undefined, seedTask('a', 'todo')), {
      id: 'a',
      projectId: 'p1',
      nowIso: NOW_ISO,
    });

    expect('userLabel' in next).toBe(false);
  });

  test('validates blank projectId before missing card id', () => {
    const board = boardOf('Ann', seedTask('a', 'todo'));

    for (const blank of ['', '   ', '\t\n']) {
      expect(() => setCardAssignee(board, { id: 'missing', projectId: blank, nowIso: 'T' })).toThrow(
        'Project id is required',
      );
    }
    expect(() => setCardAssignee(board, { id: 'missing', projectId: 'p1', nowIso: 'T' })).toThrow(
      'Card not found: missing',
    );
  });
});

describe('clearCardAssignee', () => {
  test('removes only assigneeProjectId, updates timestamp, and keeps extra keys', () => {
    const comments = [
      { author: 'Ann', authorKind: 'human' as const, text: 'Hi', createdAtIso: 'T1' },
    ];
    const t0 = seedTask('a', 'todo');
    const t1 = seedTask('b', 'review', {
      priority: 2,
      comments,
      assigneeProjectId: 'proj-1',
      futureKey: 'x',
    });
    const input: ClearCardAssigneeInput = { id: 'b', nowIso: NOW_ISO };

    const next = clearCardAssignee(boardOf('Ann', t0, t1), input);
    const cleared = next.tasks[1] as unknown as TaskCard & Record<string, unknown>;

    expect('assigneeProjectId' in cleared).toBe(false);
    expect(cleared.updatedAtIso).toBe(NOW_ISO);
    expect(cleared.columnId).toBe('review');
    expect(cleared.priority).toBe(2);
    expect(cleared.comments).toBe(comments);
    expect(cleared.futureKey).toBe('x');
    expect(next.tasks[0]).toBe(t0);
    expect(next.userLabel).toBe('Ann');

    const unlabeled = clearCardAssignee(boardOf(undefined, t1), input);
    expect('userLabel' in unlabeled).toBe(false);
  });

  test('throws Card not found when card is missing', () => {
    expect(() =>
      clearCardAssignee(boardOf(undefined, seedTask('a', 'todo')), { id: 'missing', nowIso: 'T' }),
    ).toThrow('Card not found: missing');
  });
});

describe('columns, idempotency, immutability, limits, and existing commands', () => {
  test('accepts all eight columns including archived and allows idempotent repeats', () => {
    for (const column of BOARD_COLUMNS) {
      const assigned = setCardAssignee(boardOf(undefined, seedTask('a', column.id)), {
        id: 'a',
        projectId: 'p1',
        nowIso: 'T1',
      });
      const again = setCardAssignee(assigned, { id: 'a', projectId: 'p1', nowIso: 'T2' });
      const cleared = clearCardAssignee(again, { id: 'a', nowIso: 'T3' });
      const clearedAgain = clearCardAssignee(cleared, { id: 'a', nowIso: 'T4' });

      expect(again.tasks[0]?.columnId).toBe(column.id);
      expect(again.tasks[0]?.assigneeProjectId).toBe('p1');
      expect(again.tasks[0]?.updatedAtIso).toBe('T2');
      expect('assigneeProjectId' in (clearedAgain.tasks[0] ?? {})).toBe(false);
      expect(clearedAgain.tasks[0]?.updatedAtIso).toBe('T4');
    }
  });

  test('does not mutate inputs on success or throw and imposes no projectId limit', () => {
    const board = boardOf('Ann', seedTask('a', 'todo', { assigneeProjectId: 'p1' }));
    const boardCopy = structuredClone(board);
    const setInput: SetCardAssigneeInput = { id: 'a', projectId: 'p2', nowIso: NOW_ISO };
    const setCopy = structuredClone(setInput);
    const clearInput: ClearCardAssigneeInput = { id: 'a', nowIso: NOW_ISO };
    const clearCopy = structuredClone(clearInput);

    setCardAssignee(board, setInput);
    clearCardAssignee(board, clearInput);
    expect(board).toEqual(boardCopy);
    expect(setInput).toEqual(setCopy);
    expect(clearInput).toEqual(clearCopy);

    const badSet: SetCardAssigneeInput = { id: 'nope', projectId: '  ', nowIso: NOW_ISO };
    const badClear: ClearCardAssigneeInput = { id: 'nope', nowIso: NOW_ISO };
    expect(() => setCardAssignee(board, badSet)).toThrow();
    expect(() => clearCardAssignee(board, badClear)).toThrow();
    expect(board).toEqual(boardCopy);

    const hugeId = 'P'.repeat(100_000);
    const huge = setCardAssignee(board, { id: 'a', projectId: hugeId, nowIso: NOW_ISO });
    expect(huge.tasks[0]?.assigneeProjectId).toBe(hugeId);
  });

  test('createCard omits assigneeProjectId while updateCard, moveCard, and addComment keep or omit it', () => {
    const created = createCard(createEmptyBoard(), {
      id: 'new',
      title: 'T',
      columnId: 'todo',
      nowIso: NOW_ISO,
    });
    expect(Object.keys(created.tasks[0] ?? {}).sort()).toEqual([
      'columnId',
      'createdAtIso',
      'description',
      'id',
      'title',
      'updatedAtIso',
    ]);
    expect('assigneeProjectId' in (created.tasks[0] ?? {})).toBe(false);

    const base = boardOf(
      'Ann',
      seedTask('assigned', 'todo', { priority: 1, assigneeProjectId: 'proj-1' }),
      seedTask('unassigned', 'todo'),
    );
    const edited = updateCard(
      updateCard(base, {
        id: 'assigned',
        title: 'Edited',
        description: 'D',
        priorityText: '',
        nowIso: 'T2',
      }),
      { id: 'unassigned', title: 'Edited2', description: '', priorityText: '', nowIso: 'T2' },
    );
    expect(edited.tasks[0]?.assigneeProjectId).toBe('proj-1');
    expect('priority' in (edited.tasks[0] ?? {})).toBe(false);
    expect('assigneeProjectId' in (edited.tasks[1] ?? {})).toBe(false);

    const moved = moveCard(
      moveCard(base, { id: 'assigned', columnId: 'ready', nowIso: 'T2' }),
      { id: 'unassigned', columnId: 'ready', nowIso: 'T2' },
    );
    expect(moved.tasks[0]?.assigneeProjectId).toBe('proj-1');
    expect('assigneeProjectId' in (moved.tasks[1] ?? {})).toBe(false);

    const commented = addComment(
      addComment(base, { id: 'assigned', text: 'note', nowIso: 'T2' }),
      { id: 'unassigned', text: 'note', nowIso: 'T2' },
    );
    expect(commented.tasks[0]?.assigneeProjectId).toBe('proj-1');
    expect('assigneeProjectId' in (commented.tasks[1] ?? {})).toBe(false);
  });
});
```

- [ ] **Step 2: Run domain tests (expect red)**

Run: `bun test tests/cardAssigneeDomain.test.ts` (expect compilation/export failure because `setCardAssignee` and `clearCardAssignee` do not exist yet).

### Task 1.2: Implement domain assignee functions (green)

**Files:**
- Modify: `src/domain/board.ts`
- Modify: `src/domain/index.ts`

- [ ] **Step 1: Update `src/domain/board.ts`**

Add `readonly assigneeProjectId?: string;` after `comments` on `TaskCard`:

```ts
  // Optional: never stored as an empty array by domain functions.
  readonly comments?: readonly CardComment[];
  // Optional: omitted unless a project is assigned.
  readonly assigneeProjectId?: string;
```

Add `SetCardAssigneeInput`, `ClearCardAssigneeInput`, private `withoutAssignee`, `setCardAssignee`, and `clearCardAssignee` after `setUserLabel` (keeping `createCard`, `updateCard`, `moveCard`, `addComment` untouched):

```ts
export interface SetCardAssigneeInput {
  readonly id: string;
  readonly projectId: string;
  readonly nowIso: string;
}

export interface ClearCardAssigneeInput {
  readonly id: string;
  readonly nowIso: string;
}

function withoutAssignee(card: TaskCard): Omit<TaskCard, 'assigneeProjectId'> {
  const { assigneeProjectId: _omitted, ...rest } = card;
  return rest;
}

// Pure command: replaces one card in place with the opaque project id and updated timestamp.
export function setCardAssignee(board: BoardState, input: SetCardAssigneeInput): BoardState {
  if (input.projectId.trim() === '') {
    throw new Error('Project id is required');
  }
  const index = board.tasks.findIndex((task) => task.id === input.id);
  const old = board.tasks[index];
  if (old === undefined) {
    throw new Error(`Card not found: ${input.id}`);
  }
  const next: TaskCard = {
    ...old,
    assigneeProjectId: input.projectId,
    updatedAtIso: input.nowIso,
  };
  return {
    ...board,
    columns: BOARD_COLUMNS,
    tasks: board.tasks.map((task, position) => (position === index ? next : task)),
  };
}

// Pure command: removes only assigneeProjectId on one card and updates timestamp.
export function clearCardAssignee(board: BoardState, input: ClearCardAssigneeInput): BoardState {
  const index = board.tasks.findIndex((task) => task.id === input.id);
  const old = board.tasks[index];
  if (old === undefined) {
    throw new Error(`Card not found: ${input.id}`);
  }
  const next: TaskCard = {
    ...withoutAssignee(old),
    updatedAtIso: input.nowIso,
  };
  return {
    ...board,
    columns: BOARD_COLUMNS,
    tasks: board.tasks.map((task, position) => (position === index ? next : task)),
  };
}
```

- [ ] **Step 2: Export from `src/domain/index.ts`**

Add `type ClearCardAssigneeInput`, `clearCardAssignee`, `type SetCardAssigneeInput`, and `setCardAssignee` in alphabetical order matching existing exports.

- [ ] **Step 3: Verify green + typecheck + lint**

1. `bun test tests/cardAssigneeDomain.test.ts` (0 failures)
2. `bun run typecheck` (exit 0)
3. `bun run lint` (exit 0)
4. Tick `1.1` and `1.2` in `tasks.md`.

---

## Group 2: Store Serialization and Validation

### Task 2.1: Store assignee tests (red)

**Files:**
- Create: `tests/cardAssigneeStore.test.ts`

- [ ] **Step 1: Create `tests/cardAssigneeStore.test.ts`**

Cover:
- Round trip of `assigneeProjectId` verbatim (`' proj-1 '`) on cards with and without `priority`/`comments` via `serializeBoardState` / `deserializeBoardState` and `createHostBoardRepository`.
- Canonical key order: top-level `['tasks']` or `['tasks', 'userLabel']`; full card `['id', 'title', 'description', 'columnId', 'createdAtIso', 'updatedAtIso', 'priority', 'comments', 'assigneeProjectId']`; assigned-only card `['id', 'title', 'description', 'columnId', 'createdAtIso', 'updatedAtIso', 'assigneeProjectId']`; unassigned card omits `'assigneeProjectId'`.
- Unknown task key (`futureKey: 'x'`) alongside `assigneeProjectId: 'p1'` is stripped on `deserializeBoardState` and omitted on `serializeBoardState`.
- Slice 4/5 board JSON (`tasks` without `assigneeProjectId`, with/without `priority`/`comments`/`userLabel`) stays byte-identical across `deserializeBoardState` -> `serializeBoardState` and `loadBoard` performs zero `storage.set` calls.
- Malformed `assigneeProjectId` values (`null`, `''`, `'   '`, `'\t\n'`, `42`, `true`, `[]`, `{}`) each throw `'Invalid task record: malformed fields'`.
- Validation order: payload with both malformed `assigneeProjectId` (`''`) and malformed `userLabel` (`123`) throws `'Invalid task record: malformed fields'` (task error before top-level `userLabel` error `'Invalid board payload in storage'`).
- Large valid assigned board (> `GUEST_STORAGE_VALUE_BYTES`) loads cleanly via `loadBoard` without writing storage, while `saveBoard` rejects with `/^Board is too large for host storage: \d+ bytes, limit 65536$/` and performs zero `storage.set` calls.

- [ ] **Step 2: Run store tests (expect red)**

Run: `bun test tests/cardAssigneeStore.test.ts` (expect failures on round trip, canonical key order, and malformed `assigneeProjectId`).

### Task 2.2: Implement store persistence and validation (green)

**Files:**
- Modify: `src/store/boardRepository.ts`

- [ ] **Step 1: Update `parseTaskCard` and `serializeBoardState` in `src/store/boardRepository.ts`**

In `parseTaskCard`, right after parsing `comments`:

```ts
  let assigneeProjectId: string | undefined;
  if ('assigneeProjectId' in raw) {
    if (typeof raw.assigneeProjectId !== 'string' || raw.assigneeProjectId.trim() === '') {
      throw new Error('Invalid task record: malformed fields');
    }
    assigneeProjectId = raw.assigneeProjectId;
  }

  return {
    id,
    title,
    description,
    columnId,
    createdAtIso,
    updatedAtIso,
    ...(priority === undefined ? {} : { priority }),
    ...(comments === undefined ? {} : { comments }),
    ...(assigneeProjectId === undefined ? {} : { assigneeProjectId }),
  };
```

In `serializeBoardState`, append after `comments`:

```ts
      ...(task.assigneeProjectId === undefined
        ? {}
        : { assigneeProjectId: task.assigneeProjectId }),
```

- [ ] **Step 2: Verify green + typecheck + lint**

1. `bun test tests/cardAssigneeStore.test.ts tests/domain.test.ts tests/commentStore.test.ts tests/cardEditing.test.ts tests/cardMove.test.ts` (0 failures)
2. `bun run typecheck` (exit 0)
3. `bun run lint` (exit 0)
4. Tick `2.1` and `2.2` in `tasks.md`.

---

## Group 3: Test Support

### Task 3.1: Extend test support modules and surface test host stub

**Files:**
- Modify: `tests/support/dom.ts`
- Modify: `tests/support/host.ts`
- Modify: `tests/support/panel.ts`
- Modify: `tests/surface.test.ts`

Note: `bun run typecheck` is knowingly red after this step until `5.2` adds `BoardHandlers.onSetCardAssignee`, `BoardHandlers.onClearCardAssignee`, and `SurfaceRenderer.setProjects`.

- [ ] **Step 1: Update `tests/support/dom.ts`**

Add `onSetCardAssignee` and `onClearCardAssignee` to `UNUSED_HANDLERS`:

```ts
export const UNUSED_HANDLERS: BoardHandlers = {
  onCreateCard: () => Promise.reject(new Error('unused')),
  onUpdateCard: () => Promise.reject(new Error('unused')),
  onMoveCard: () => Promise.reject(new Error('unused')),
  onAddComment: () => Promise.reject(new Error('unused')),
  onSetUserLabel: () => Promise.reject(new Error('unused')),
  onSetCardAssignee: () => Promise.reject(new Error('unused')),
  onClearCardAssignee: () => Promise.reject(new Error('unused')),
  onOpenUrl: () => Promise.reject(new Error('unused')),
};
```

- [ ] **Step 2: Update `tests/support/host.ts`**

Replace line 1 with `import type { GuestProject, GuestProjectsSnapshot, HostClient, JsonValue } from '@openchamber/sdk';` and add `import type { ProjectsState } from '../../src/host/projects.ts';`.

Update `seedCard`:
```ts
export function seedCard(
  id: string,
  columnId: ColumnId,
  title = id,
  comments?: readonly CardComment[],
  assigneeProjectId?: string,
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
  };
}
```

Extend `FakeHost` and `fakeHost(store: Map<string, JsonValue> = new Map(), projects: GuestProject[] = [])`:
- Define `type OnProjectsStep = (listener: (snapshot: GuestProjectsSnapshot) => void) => Promise<() => void>;` and `type ProjectsListener = (snapshot: GuestProjectsSnapshot) => void;`.
- Track `projectsSteps: OnProjectsStep[]`, `projectsListeners: ProjectsListener[]`, `unsubscribeCalls: number`, `emitProjects(snapshot)` (iterates `[...projectsListeners]`), and `nextOnProjects(step)`.
- Implement `onProjects`: if `projectsSteps.shift()` returns a `step`, return `step(listener)` directly (exclusive); otherwise push `listener` into `projectsListeners`, call `listener({ kind: 'projects', state: 'ready', projects })` synchronously, and return `Promise.resolve(() => { fake.unsubscribeCalls += 1; const index = fake.projectsListeners.indexOf(listener); if (index >= 0) { fake.projectsListeners.splice(index, 1); } })`.
- Implement `listProjects: async () => ({ kind: 'projects', state: 'ready', projects })`.
- Attach `onProjects` and `listProjects` onto `fake.host`.
- Extend `RendererSpy` and `rendererSpy()` with `readonly projectStates: ProjectsState[]` and `setProjects: (state: ProjectsState) => { projectStates.push(state); }` on `renderer`.

- [ ] **Step 3: Update `tests/support/panel.ts`**

Update `panelButton` and `panelAllButtons` filters to exclude both `section.card-comments` and `section.card-assignee`:

```ts
    .filter(
      (node) =>
        node.closest('section.card-comments') === null &&
        node.closest('section.card-assignee') === null,
    )
```

Add assignee helpers:

```ts
export function assigneeSection(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>('section.card-assignee');
}

export function assigneeTrigger(root: HTMLElement): HTMLButtonElement {
  const node = root.querySelector<HTMLButtonElement>('section.card-assignee button.oc-sdk-trigger');
  if (!node) {
    throw new Error('assignee trigger missing');
  }
  return node;
}

export function assigneeTriggerText(root: HTMLElement): string {
  return (
    root.querySelector('section.card-assignee button.oc-sdk-trigger .oc-sdk-trigger-value')
      ?.textContent ?? ''
  );
}

export function openAssignee(root: HTMLElement): void {
  if (root.querySelector('section.card-assignee .oc-sdk-popup') === null) {
    assigneeTrigger(root).click();
  }
}

export function assigneeOptionLabels(root: HTMLElement): string[] {
  return [
    ...root.querySelectorAll(
      'section.card-assignee [role="option"] > .oc-sdk-option-label',
    ),
  ].map((node) => node.textContent ?? '');
}

export function pickAssignee(root: HTMLElement, projectId: string): void {
  openAssignee(root);
  const labelId = root.querySelector('section.card-assignee .oc-sdk-field-label')?.id ?? '';
  if (!labelId.endsWith('-label')) {
    throw new Error(`assignee select label id unexpected: ${labelId}`);
  }
  const uid = labelId.slice(0, -'-label'.length);
  const targetId = `${uid}-${projectId}`;
  const option = [
    ...root.querySelectorAll<HTMLButtonElement>('section.card-assignee [role="option"]'),
  ].find((node) => node.id === targetId);
  if (!option) {
    throw new Error(`assignee option missing: ${projectId}`);
  }
  option.click();
}

export function assigneeButton(root: HTMLElement, label: string): HTMLButtonElement {
  const found = [...root.querySelectorAll<HTMLButtonElement>('section.card-assignee button')]
    .filter((node) => node.closest('.oc-sdk-select') === null)
    .find((node) => node.textContent === label);
  if (!found) {
    throw new Error(`assignee button missing: ${label}`);
  }
  return found;
}

export function assigneeButtons(root: HTMLElement): string[] {
  return [...root.querySelectorAll<HTMLButtonElement>('section.card-assignee button')]
    .filter((node) => node.closest('.oc-sdk-select') === null)
    .map((node) => node.textContent ?? '');
}
```
(`assigneeButtons` intentionally excludes the entire `.oc-sdk-select` subtree — trigger and popup options — matching `design.md` and returning `['Unassign']` when assigned or `[]` otherwise; the trigger is checked separately via `assigneeTrigger` / `assigneeTriggerText`.)

- [ ] **Step 4: Update `tests/surface.test.ts`**

In `hostFor`, import `type GuestProjectsSnapshot` from `@openchamber/sdk` (added to the `@openchamber/sdk` type import at top of file) and include:

```ts
    const onProjects = async (listener: (snapshot: GuestProjectsSnapshot) => void) => {
      listener({ kind: 'projects', state: 'ready', projects: [] });
      return () => undefined;
    };
    return { host: { storage, onProjects } as unknown as HostClient, calls };
```

- [ ] **Step 5: Run full test suite**

Run: `bun test` (expect 0 failures; tick `3.1` in `tasks.md`).

---

## Group 4: Host Project Subscription

### Task 4.1: Host project subscription tests (red)

**Files:**
- Create: `tests/hostProjects.test.ts`

- [ ] **Step 1: Create `tests/hostProjects.test.ts`**

Cover every scenario of `Host project subscription adapter` and barrel export check:
- `src/host/index.ts` exports `PROJECTS_LOAD_ERROR_MESSAGE === 'Failed to load projects'` and `subscribeHostProjects`.
- Sync `ready` snapshot emits `[ { status: 'ready', projects: [p1] } ]` with no synthetic `'loading'`.
- Async registration emits `{ status: 'loading', projects: [] }`, maps `loading`, `ready`, and `error` (`message: PROJECTS_LOAD_ERROR_MESSAGE`), and defensively clones `{ id, name, directory }` so external mutation of input `GuestProject` does not alter received `ProjectsState`.
- Sync throw `new Error('NOT_GRANTED')` emits only `{ status: 'error', projects: [], message: 'NOT_GRANTED' }` (no `'loading'`) and calls `host.onProjects` once.
- Async rejection (`'denied'` and `new HostRequestError('NOT_GRANTED', 'denied')`) emits `'loading'` then `'error'` with `projects: []` and calls `host.onProjects` once.
- Promise rejecting after a `ready` snapshot with `[p1]` emits `{ status: 'error', projects: [], message: 'x' }`, ignores later listener snapshots, and `cancel()` invokes no unsubscribe.
- Cancel before promise resolve invokes resolved unsubscribe immediately once, ignores later listener snapshots, and keeps second `cancel()` idempotent; cancel before promise reject emits no post-cancel error; double cancel after resolve invokes host unsubscribe once and ignores later snapshots.
- Source inspection of `src/host/projects.ts` confirms zero occurrences of `typeof host.onProjects`, and passing `{}` (`as unknown as HostClient`) emits a single `{ status: 'error', projects: [], message }` with no prior `'loading'`.

- [ ] **Step 2: Run host project tests (expect red)**

Run: `bun test tests/hostProjects.test.ts` (expect import failure because `src/host/projects.ts` does not exist yet).

### Task 4.2: Implement host project subscription adapter (green)

**Files:**
- Create: `src/host/projects.ts`
- Modify: `src/host/index.ts`

- [ ] **Step 1: Create `src/host/projects.ts`**

```ts
import type { GuestProject, GuestProjectsSnapshot, HostClient } from '@openchamber/sdk';

export const PROJECTS_LOAD_ERROR_MESSAGE = 'Failed to load projects';

export type ProjectsState =
  | { readonly status: 'loading'; readonly projects: readonly GuestProject[] }
  | { readonly status: 'ready'; readonly projects: readonly GuestProject[] }
  | {
      readonly status: 'error';
      readonly projects: readonly GuestProject[];
      readonly message: string;
    };

function messageOf(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

function cloneProjects(projects: readonly GuestProject[]): readonly GuestProject[] {
  return projects.map((project) => ({
    id: project.id,
    name: project.name,
    directory: project.directory,
  }));
}

function toProjectsState(snapshot: GuestProjectsSnapshot): ProjectsState {
  const projects = cloneProjects(snapshot.projects);
  switch (snapshot.state) {
    case 'loading':
      return { status: 'loading', projects };
    case 'ready':
      return { status: 'ready', projects };
    case 'error':
      return { status: 'error', projects, message: PROJECTS_LOAD_ERROR_MESSAGE };
  }
}

// Subscribes to live host project snapshots; registration runs without retrying on failure.
export function subscribeHostProjects(
  host: HostClient,
  onState: (state: ProjectsState) => void,
): () => void {
  let active = true;
  let received = false;
  let stop: (() => void) | undefined;

  const fail = (reason: unknown): void => {
    if (!active) {
      return;
    }
    active = false;
    onState({ status: 'error', projects: [], message: messageOf(reason) });
  };

  try {
    const pending = host.onProjects((snapshot) => {
      if (!active) {
        return;
      }
      received = true;
      onState(toProjectsState(snapshot));
    });
    if (!received && active) {
      onState({ status: 'loading', projects: [] });
    }
    pending.then((unsubscribe) => {
      if (!active) {
        unsubscribe();
        return;
      }
      stop = unsubscribe;
    }, fail);
  } catch (reason) {
    fail(reason);
  }

  return () => {
    if (!active) {
      return;
    }
    active = false;
    const unsubscribe = stop;
    stop = undefined;
    unsubscribe?.();
  };
}
```

- [ ] **Step 2: Re-export from `src/host/index.ts`**

```ts
export { bootstrapHostSurface, type HostBootstrapOptions } from './bootstrap.ts';
export {
  PROJECTS_LOAD_ERROR_MESSAGE,
  type ProjectsState,
  subscribeHostProjects,
} from './projects.ts';
```

- [ ] **Step 3: Verify green + lint**

1. `bun test tests/hostProjects.test.ts` (0 failures)
2. `bun run lint` (exit 0)
3. Tick `4.1` and `4.2` in `tasks.md`.

---

## Group 5: Assignee Commands and Host Ready Wiring

### Task 5.1: Command and ready subscription wiring tests (red)

**Files:**
- Create: `tests/assigneeCommand.test.ts`

- [ ] **Step 1: Create `tests/assigneeCommand.test.ts`**

Cover:
- `onSetCardAssignee` and `onClearCardAssignee` persist once under `kanban-flow.board` with injected `deps.nowIso()`, returning updated `BoardState`, without creating other storage keys or calling `storage.delete`.
- Idempotent repeats (`onSetCardAssignee('a', 'p1')` when already `'p1'`, `onClearCardAssignee('a')` when already unassigned) write once with updated `updatedAtIso`.
- Failures: read error (`e`, 0 sets), blank `projectId` (`'   '` -> `'Project id is required'`, 0 sets), missing card (`'Card not found: a'`, 0 sets), oversize (`/^Board is too large for host storage: \d+ bytes, limit 65536$/`, 0 sets), write error (`e`, 1 set) — each rejects cleanly, leaves load token unchanged (verified via a pending earlier load before command, or resolved board unchanged), and does not stall a subsequent `onSetCardAssignee`/`onClearCardAssignee`/`onCreateCard`.
- Queue serialization with `onCreateCard`: starting `onCreateCard` then `onSetCardAssignee` waits until create finishes saving before reading.
- Stale earlier load settling after `onSetCardAssignee` or `onClearCardAssignee` paints nothing.
- Two surfaces (panel & page) overlapping reads on same store: panel saves `p1`, page `storage.set` completes last with `p2` -> stored `assigneeProjectId === 'p2'` and panel renders stay unchanged.
- `ready(host)` starts `host.onProjects` before `storage.get`, settles strictly with `loadBoard` even if `onProjects` promise stays pending, throws synchronously, or rejects (verified by arming `nextOnProjects` with a step recording `fake.getKeys.length === 0` when `host.onProjects` is called).
- Repeated `ready(host)` cancels old project subscription before calling new `host.onProjects` (verified by `nextOnProjects` recording `fake.unsubscribeCalls === 1` when new `host.onProjects` is called) and emits `{ status: 'loading', projects: [] }` to `renderer.setProjects` until new subscription emits (when async).
- Source checks: `src/ui/boardReady.ts` has exactly one `saveBoard(`, zero `randomUUID`/`toISOString`, imports `subscribeHostProjects` from `'../host/projects.ts'` (not `'../host/index.ts'`); `src/panel.ts`, `src/page.ts`, and `src/ui/surfaceRenderer.ts` contain zero `saveBoard`, `.get(`, `.set(`, `.delete(`.

- [ ] **Step 2: Run command tests (expect behavioral red)**

Run: `bun test tests/assigneeCommand.test.ts` (behavioral tests and the `subscribeHostProjects` import guard fail; the `saveBoard(`/clock/storage guards already pass).

### Task 5.2: Implement command handlers and `ready(host)` subscription wiring (green)

**Files:**
- Modify: `src/ui/surfaceRenderer.ts`
- Modify: `src/ui/boardReady.ts`

- [ ] **Step 1: Add minimal bridge on `src/ui/surfaceRenderer.ts`**

Add `import type { ProjectsState } from '../host/projects.ts';`, extend `BoardHandlers` with:

```ts
  onSetCardAssignee(cardId: string, projectId: string): Promise<BoardState>;
  onClearCardAssignee(cardId: string): Promise<BoardState>;
```

and add bridge method on `SurfaceRenderer` (with no unused `private projects` field yet so `noUnusedLocals` stays green; `6.4a` deletes this bridge and replaces it with store-only `setProjects`):

```ts
  setProjects(_projects: ProjectsState): void {}
```

- [ ] **Step 2: Update `src/ui/boardReady.ts`**

Import `clearCardAssignee` and `setCardAssignee` from `../domain/index.ts` and `subscribeHostProjects` from `../host/projects.ts`.

Add handlers in `handlers`:

```ts
    onSetCardAssignee: (cardId, projectId) =>
      applyAndSave((board) =>
        setCardAssignee(board, { id: cardId, projectId, nowIso: deps.nowIso() }),
      ),
    onClearCardAssignee: (cardId) =>
      applyAndSave((board) => clearCardAssignee(board, { id: cardId, nowIso: deps.nowIso() })),
```

Inside `createBoardReady`, add `let stopProjects: (() => void) | undefined;` and update the returned `ready` function (keeping everything from `const token = ++current;` onward identical to existing `src/ui/boardReady.ts`):

```ts
  return async (host) => {
    latestHost = host;
    stopProjects?.();
    stopProjects = undefined;
    stopProjects = subscribeHostProjects(host, (projects) => renderer.setProjects(projects));
    const token = ++current;
    try {
      const state = await createHostBoardRepository(host.storage).loadBoard(BOARD_STORAGE_KEY);
      if (token !== current) {
        return;
      }
      renderer.renderBoard(state, handlers);
    } catch (reason) {
      if (token !== current) {
        return;
      }
      if (reason instanceof Error) {
        renderer.renderError(reason.message);
        return;
      }
      renderer.clear();
    }
  };
```

- [ ] **Step 3: Verify green + full test suite + typecheck + lint**

1. `bun test tests/assigneeCommand.test.ts` (0 failures)
2. `bun test` (full suite: 0 failures)
3. `bun run typecheck` (exit 0)
4. `bun run lint` (exit 0)
5. Tick `5.1` and `5.2` in `tasks.md`.

---

## Group 6: Manifest, Assignee UI, Detail Integration, and Styles

### Task 6.1: CSS and source-guard tests (red)

**Files:**
- Create: `tests/assigneeStyles.test.ts`

- [ ] **Step 1: Create `tests/assigneeStyles.test.ts`**

Cover:
- `declarationsOf` checks on `panel/style.css` for `.card-assignee`, `.card-assignee-row`, `.card-assignee-current`, `.card-assignee-status`, `.card-assignee-host-error`, `.card-assignee-error`, verifying required declarations, no `--[\w-]+\s*:`, and no `px`.
- Source checks: `src/ui/surfaceRenderer.ts` uses `import type` for `ProjectsState` from `'../host/projects.ts'` (not `'../host/index.ts'`), contains none of `.get(`, `.set(`, `.delete(`, `saveBoard`, `focus(`, `scrollIntoView`, `/blocked|done|archived/`, and scanning every file from `new Bun.Glob('src/**/*.ts').scan()` over full source text (comments included) confirms zero matches for `/\b(startSession|openSession|listProjects|listWorktrees|listSessions)\b/`.

- [ ] **Step 2: Run CSS and source tests (expect CSS red)**

Run: `bun test tests/assigneeStyles.test.ts` (source guards pass; CSS checks fail before `6.3`). Tick `6.1`.

### Task 6.2: Update existing impacted tests (red)

**Files:**
- Modify: `tests/manifest.test.ts`
- Modify: `tests/createCard.test.ts`
- Modify: `tests/commentPanel.test.ts`
- Modify: `tests/moveButtons.test.ts`

- [ ] **Step 1: Update `tests/manifest.test.ts`**

Replace `expect(result.manifest.contributes).not.toHaveProperty('capabilities');` with:
```ts
expect(result.manifest.contributes.capabilities).toEqual(['sessions']);
```

- [ ] **Step 2: Update `tests/createCard.test.ts`**

In `mounts only the allowed controls`:
- Import `assigneeButtons`, `assigneeSection`, `assigneeTrigger`, `assigneeTriggerText` from `./support/panel.ts`.
- Assert `assigneeSection(root)` is non-null, `assigneeTriggerText(root)` is `'No projects available'`, `assigneeTrigger(root).disabled` is `true`, `inside('section.card-assignee')` equals `['No projects available']`, and total button counts are `23` (unlabeled) and `24` (labeled).
- Assert `assigneeSection(root)` is `null` in edit mode.
- Add two explicit project-listed checks with `[{ id: 'p1', name: 'App', directory: '/app' }]`:
  - Assigned card check (`boardOf(seedCard('a', 'todo', 'a', undefined, 'p1'), seedCard('b', 'done'))` and labeled `boardWithLabel('Ann', ...)`): run `plus(root, 'ready').click()`, `cardNode(root, 'a').click()`, `panelButton(root, 'Move to Done').click()`, and assert `assigneeTriggerText(root) === 'App'`, `assigneeButtons(root)` equal `['Unassign']`, and total button counts are `24` (unlabeled) and `25` (labeled).
  - Unassigned card check on the same board: open `cardNode(root, 'b').click()` without `Move to Done`, and assert `assigneeTriggerText(root) === 'Unassigned'` and `assigneeButtons(root)` equal `[]`.

- [ ] **Step 3: Update `tests/commentPanel.test.ts`**

Update the `section.card-detail` view-mode `children` array expectation to:
```ts
    expect(children).toEqual([
      'card-detail-title',
      'card-detail-priority',
      'card-assignee',
      'card-detail-description',
      'card-detail-actions',
      'card-detail-move',
      'card-comments',
    ]);
```

- [ ] **Step 4: Update `tests/moveButtons.test.ts`**

Import `assigneeButtons`, `assigneeSection` from `./support/panel.ts`. Keep `a card in To Do shows the other seven columns and the nine buttons` testing `panelAllButtons(root)` equals `['Edit', 'Close', ...ALL_MOVE_LABELS]`, and add a new test `an assigned card keeps the nine panel buttons and shows Unassign` opening `seedCard('a', 'todo', 'a', undefined, 'p1')`:
- in view mode assert `panelAllButtons(root)` equals `['Edit', 'Close', ...ALL_MOVE_LABELS]` and `assigneeButtons(root)` equals `['Unassign']`;
- after `panelButton(root, 'Edit').click()` assert `panelAllButtons(root)` equals `['Save', 'Cancel']` and `assigneeSection(root)` is `null`.

- [ ] **Step 5: Run impacted tests (expect red)**

Run: `bun test tests/manifest.test.ts tests/createCard.test.ts tests/commentPanel.test.ts tests/moveButtons.test.ts` (observe failures). Tick `6.2`.

### Task 6.3: Update manifest capability and stylesheet (green for manifest + CSS)

**Files:**
- Modify: `package.json`
- Modify: `panel/style.css`

- [ ] **Step 1: Add `"capabilities": ["sessions"]` in `package.json`**

Inside `"openchamber": { "contributes": { ... } }`, add `"capabilities": ["sessions"]`.

- [ ] **Step 2: Add assignee rules to `panel/style.css`**

Append:
```css
.card-assignee {
  display: flex;
  flex-direction: column;
  gap: var(--board-gap);
  min-width: 0;
  overflow-wrap: anywhere;
}

.card-assignee-row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--board-gap);
}

.card-assignee-current,
.card-assignee-status,
.card-assignee-host-error,
.card-assignee-error {
  min-width: 0;
  overflow-wrap: anywhere;
}
```

- [ ] **Step 3: Verify manifest, CSS/source checks, typecheck, and lint**

1. `bun test tests/manifest.test.ts` (0 failures)
2. `bun test tests/assigneeStyles.test.ts` (0 failures)
3. `bun run typecheck` (exit 0)
4. `bun run lint` (exit 0)
5. Tick `6.3` in `tasks.md`.

### Task 6.4a: Static assignee paint tests (red) and static UI implementation (green)

**Files:**
- Create: `tests/assigneePanel.test.ts`
- Modify: `src/ui/surfaceRenderer.ts`

Note: Keep every symbol, string, and comment in `src/ui/surfaceRenderer.ts` free of `/blocked|done|archived/`, `.get(`, `.set(`, `.delete(`, `saveBoard`, `focus(`, and `scrollIntoView`.

- [ ] **Step 1: Create `tests/assigneePanel.test.ts` (red)**

Call `renderer.setProjects` before `renderer.renderBoard` and cover:
- `section.card-assignee` order in `section.card-detail`: `['card-detail-title', 'card-detail-priority', 'card-assignee', 'card-detail-description', 'card-detail-actions', 'card-detail-move', 'card-comments']`.
- All 5 `mountSelect` placeholders: `'Loading projects...'` (`loading`, `[]`), `'Projects unavailable'` (`error`, `[]`), `'No projects available'` (`ready`, `[]`), `'Unassigned'` (`ready`, `[p1]`, unassigned), `'Select project'` (`ready`, `[p1]`, card `'missing-id'`), disabled trigger when `options.length === 0`, enabled trigger when `options.length > 0`.
- `div.card-assignee-current` text `'Assigned project: missing-id'` + `'Unassign'` visibility only when `card.assigneeProjectId !== undefined`.
- Retained non-empty projects during `'loading'` (`div.card-assignee-status` `'Loading projects...'`, selectable options) and `'error'` (`div.card-assignee-host-error` `'Failed to load projects'`, selectable options).
- Verbatim options (`{ id: 'empty', name: '', directory: '/d' }` -> empty label; duplicate `{ id: 'dup', name: 'First' }`, `{ id: 'dup', name: 'Second' }` -> both options shown in order).
- Empty board paints only 8 `+` buttons and no assignee control; `div.board-card` stays title-only; `Edit` mode omits `section.card-assignee`.

Run: `bun test tests/assigneePanel.test.ts` (expect behavioral failures).

- [ ] **Step 2: Extend imports, `DetailState`, `AssigneeView`, and clone/equality helpers in `src/ui/surfaceRenderer.ts`**

Update `@openchamber/sdk` / `@openchamber/sdk/ui` imports:
```ts
import type { GuestProject } from '@openchamber/sdk';
import {
  mountButton,
  mountSelect,
  mountText,
  mountTextField,
  type SelectHandle,
  type SelectProps,
} from '@openchamber/sdk/ui';
```
Add `AssigneeView`:
```ts
interface AssigneeView {
  readonly section: HTMLElement;
  readonly row: HTMLElement;
  selectHandle: SelectHandle;
}
```
Extend `DetailState`:
```ts
  assigneeBusy: 'assign' | 'clear' | null;
  assigneeError: string | undefined;
```
Initialize `assigneeBusy: null, assigneeError: undefined` in `openDetail`. Include `detail.assigneeBusy !== null` in `holdsDrafts`. Keep `assigneeBusy` and `assigneeError` untouched in `beginEdit`.

Add private state on `SurfaceRenderer`:
```ts
  private projects: ProjectsState = { status: 'loading', projects: [] };
  private assigneeView: AssigneeView | null = null;
```
Add pure helpers (`cloneProjects`, `projectsEqual`, `selectPlaceholder`):
```ts
function cloneProjects(projects: readonly GuestProject[]): readonly GuestProject[] {
  return projects.map((project) => ({
    id: project.id,
    name: project.name,
    directory: project.directory,
  }));
}

function projectsEqual(a: ProjectsState, b: ProjectsState): boolean {
  if (a.status !== b.status) {
    return false;
  }
  if (a.status === 'error' && b.status === 'error' && a.message !== b.message) {
    return false;
  }
  if (a.projects.length !== b.projects.length) {
    return false;
  }
  return a.projects.every((item, index) => {
    const other = b.projects[index];
    return (
      other !== undefined &&
      item.id === other.id &&
      item.name === other.name &&
      item.directory === other.directory
    );
  });
}

function selectPlaceholder(
  status: ProjectsState['status'],
  optionCount: number,
  assigned: boolean,
): string {
  if (optionCount === 0) {
    if (status === 'loading') {
      return 'Loading projects...';
    }
    if (status === 'error') {
      return 'Projects unavailable';
    }
    return 'No projects available';
  }
  return assigned ? 'Select project' : 'Unassigned';
}
```

- [ ] **Step 3: Paint `section.card-assignee`, dispose cleanly in `removeRendered()`, and replace `5.2` stub with store-only `setProjects`**

Delete the `5.2` stub `setProjects(_projects: ProjectsState): void {}` and replace it with store-only `setProjects(next)` (only one `setProjects` method in class; `6.4c` adds `syncAssigneeView` inside it):
```ts
  setProjects(next: ProjectsState): void {
    if (projectsEqual(this.projects, next)) {
      return;
    }
    const projects = cloneProjects(next.projects);
    this.projects =
      next.status === 'error'
        ? { status: 'error', projects, message: next.message }
        : { status: next.status, projects };
  }
```
In `removeRendered()` (single disposal before resetting `this.assigneeView = null`):
```ts
    this.assigneeView?.selectHandle.dispose();
    this.assigneeView = null;
```
In `paintDetailView`, call `this.paintAssigneeSection(panel, card, detail)` between `div.card-detail-priority` and `div.card-detail-description` (`buildSelectProps` uses return type `SelectProps & { readonly placeholder: string; readonly disabled: boolean }` to satisfy `exactOptionalPropertyTypes` in `6.4c`):
```ts
  private buildSelectProps(
    card: TaskCard,
    detail: DetailState,
  ): SelectProps & { readonly placeholder: string; readonly disabled: boolean } {
    const projects = this.projects.projects;
    const options = projects.map((project) => ({
      id: project.id,
      label: project.name,
      hint: project.directory,
    }));
    const matched =
      card.assigneeProjectId === undefined
        ? undefined
        : projects.find((project) => project.id === card.assigneeProjectId);
    return {
      label: 'Assignee',
      value: matched === undefined ? null : matched.id,
      options,
      onChange: (projectId) => this.submitAssign(projectId),
      placeholder: selectPlaceholder(
        this.projects.status,
        options.length,
        card.assigneeProjectId !== undefined,
      ),
      disabled: options.length === 0 || detail.assigneeBusy !== null,
    };
  }

  private paintAssigneeNotes(section: HTMLElement, card: TaskCard, detail: DetailState): void {
    const projects = this.projects.projects;
    const matched =
      card.assigneeProjectId === undefined
        ? undefined
        : projects.find((project) => project.id === card.assigneeProjectId);
    if (card.assigneeProjectId !== undefined && matched === undefined) {
      divWithClass('card-assignee-current', section).textContent =
        `Assigned project: ${card.assigneeProjectId}`;
    }
    if (this.projects.status === 'loading' && projects.length > 0) {
      divWithClass('card-assignee-status', section).textContent = 'Loading projects...';
    }
    if (this.projects.status === 'error') {
      divWithClass('card-assignee-host-error', section).textContent = this.projects.message;
    }
    if (detail.assigneeError !== undefined) {
      divWithClass('card-assignee-error', section).textContent = detail.assigneeError;
    }
  }

  private paintAssigneeSection(panel: HTMLElement, card: TaskCard, detail: DetailState): void {
    const section = document.createElement('section');
    section.className = 'card-assignee';
    panel.append(section);
    const row = divWithClass('card-assignee-row', section);
    const selectHandle = mountSelect(row, this.buildSelectProps(card, detail));
    if (card.assigneeProjectId !== undefined) {
      this.handles.push(
        mountButton(row, {
          label: 'Unassign',
          loading: detail.assigneeBusy === 'clear',
          disabled: detail.assigneeBusy !== null,
          onClick: () => this.submitUnassign(),
        }),
      );
    }
    this.paintAssigneeNotes(section, card, detail);
    this.assigneeView = { section, row, selectHandle };
  }
```
Keep temporary private stubs `private submitAssign(_projectId: string): void {}` and `private submitUnassign(): void {}` replaced in `6.4b`.

- [ ] **Step 4: Run `6.4a` targeted tests, full `bun test`, `typecheck`, and `lint`**

1. `bun test tests/assigneePanel.test.ts tests/createCard.test.ts tests/commentPanel.test.ts tests/moveButtons.test.ts tests/cardDrag.test.ts` (0 failures)
2. `bun test` (full suite: 0 failures)
3. `bun run typecheck` (exit 0)
4. `bun run lint` (exit 0)
5. Tick `6.4a` in `tasks.md`.

### Task 6.4b: Interactive command tests (red) and command lifecycle implementation (green)

**Files:**
- Create: `tests/assigneePanelCommand.test.ts`
- Modify: `src/ui/surfaceRenderer.ts`

- [ ] **Step 1: Create `tests/assigneePanelCommand.test.ts` (red)**

Cover:
- Picking project `p1` (calls `onSetCardAssignee('a', 'p1')`), clicking `'Unassign'` (calls `onClearCardAssignee('a')`), picking whitespace project `id: '  '` (`Project id is required` in `div.card-assignee-error`, card stays unassigned).
- Busy states (`trigger.disabled === true`, trigger retains previous stored label, `'Unassign'` disabled with `data-loading="true"` on clear), `holdsDrafts` blocking card press switch while `assigneeBusy !== null` (with `commentDraft === ''`), `assigneeError` alone NOT holding panel on card switch.
- Rejection errors (`Error('boom')`, non-`Error` `7`, oversize storage error) shown in `div.card-assignee-error`, re-enabling controls.
- `'Unassign'` remains enabled when `error` + `[]` disables trigger, and clicking it clears the assignment.
- Picking the already-selected option in SDK popup closes popup without calling `onSetCardAssignee`.
- Bidirectional non-blocking: busy assign/clear does not block `Send`, `Save name`/`Change name`, `Edit`, `Close`, `Move to`, `+`, or drag-and-drop; busy `Send` / `Save name` / `nameEditing` does not block assignee select or `Unassign`.
- `Edit` preserves `assigneeBusy`/`assigneeError` while clearing `detail.error`; reject during edit surfaces in `div.card-assignee-error` after `Cancel`; resolve during edit preserves edit draft `'D'` and shows updated project after `Cancel`.
- Disappearing card on `renderBoard` closes `section.card-detail`; `Close` + reopen while assign is in flight shows non-busy panel and paints updated result cleanly on resolve without stale error.
- Load errors (`Error` and `'plain'`) drop panel; pending command resolve repaints board cleanly with no `section.card-detail` and no `section.card-move`.
- Without load error, command resolve keeps open create form and move prompt; failed assign keeps move prompt.
- Reopening after gone card or load error retains neither `assigneeBusy` nor `assigneeError`; `renderBoard` while open preserves both.
- Panel and page surfaces mount on shared store + host projects, render identical child sequence & text in `section.card-assignee`, and persist under `kanban-flow.board`.

Run: `bun test tests/assigneePanelCommand.test.ts` (expect failures).

- [ ] **Step 2: Implement `runAssigneeCommand`, `submitAssign`, and `submitUnassign` in `src/ui/surfaceRenderer.ts`**

Replace the `6.4a` stubs with:

```ts
  private runAssigneeCommand(
    busy: 'assign' | 'clear',
    call: (handlers: BoardHandlers, cardId: string) => Promise<BoardState>,
  ): void {
    const detail = this.detail;
    const handlers = this.handlers;
    if (
      detail === null ||
      handlers === undefined ||
      detail.assigneeBusy !== null ||
      detail.mode !== 'view'
    ) {
      return;
    }
    const detailId = detail.detailId;
    detail.assigneeBusy = busy;
    detail.assigneeError = undefined;
    this.paint();
    call(handlers, detail.cardId).then(
      (next) => {
        const open = this.detail;
        if (open !== null && open.detailId === detailId) {
          open.assigneeBusy = null;
          open.assigneeError = undefined;
        }
        this.renderBoard(next, handlers);
      },
      (reason: unknown) => {
        const open = this.detail;
        if (open === null || open.detailId !== detailId) {
          return;
        }
        open.assigneeBusy = null;
        open.assigneeError = messageOf(reason);
        this.paint();
      },
    );
  }

  private submitAssign(projectId: string): void {
    this.runAssigneeCommand('assign', (handlers, cardId) =>
      handlers.onSetCardAssignee(cardId, projectId),
    );
  }

  private submitUnassign(): void {
    this.runAssigneeCommand('clear', (handlers, cardId) => handlers.onClearCardAssignee(cardId));
  }
```

- [ ] **Step 3: Run `6.4b` tests, full `bun test`, `typecheck`, and `lint`**

1. `bun test tests/assigneePanelCommand.test.ts tests/cardDrag.test.ts tests/commentPanel.test.ts` (0 failures)
2. `bun test` (full suite: 0 failures)
3. `bun run typecheck` (exit 0)
4. `bun run lint` (exit 0)
5. Tick `6.4b` in `tasks.md`.

### Task 6.4c: In-place `setProjects` sync tests (red) and implementation (green)

**Files:**
- Create: `tests/assigneePanelSync.test.ts`
- Modify: `src/ui/surfaceRenderer.ts`

- [ ] **Step 1: Create `tests/assigneePanelSync.test.ts` (red)**

Cover:
- Equal `ProjectsState` DOM stillness: create `const observer = new window.MutationObserver(() => undefined); observer.observe(root, { subtree: true, childList: true, attributes: true, characterData: true });`, call `renderer.setProjects(equalState)`, `await settle()`, assert `observer.takeRecords()` has length `0` (plus positive control on a changed state having length `> 0`), and `observer.disconnect()` in `finally`.
- External mutation of passed `GuestProject` objects after `setProjects` does not affect subsequent paints.
- `setProjects` pre-paint (`this.state === undefined`) and post-`clear()` / post-`renderError()` mounts nothing, while a subsequent `renderBoard` + card open uses the retained pre-paint `ProjectsState` (`ready [p1]` -> `'Unassigned'`/`'App'`, not `'Loading projects...'`).
- `loading []` -> `ready [p1]` on assigned card removes `div.card-assignee-current`, updates trigger to `'App'`, keeps `'Unassign'`.
- In-place sync (`[p1]` -> `[p1, p2]`) keeps exact `section.card-comments` input element and draft `'draft'` untouched and keeps an open non-empty popup open with updated options.
- Transition from open popup with `[p1]` to `ready []` removes `.oc-sdk-popup` from `section.card-assignee`, disables trigger (`'No projects available'`), and keeps `'Unassign'` in `div.card-assignee-row` after the select container.
- Normalized `outerHTML` equality (`replace(/oc-sdk-select-\d+/g, 'oc-sdk-select-N')`) between full `paint()` and never-opened-popup `setProjects` sync (a popup that was opened and closed leaves `aria-expanded="false"` on the trigger and is excluded from this equality check).
- Single-disposal verification: spy on each painted `.oc-sdk-select` element's `removeEventListener` (expecting exactly 1 `'focusout'` removal call per painted panel across `renderBoard`, `clear`, `renderError`, `Close`, and `Edit`, and confirming the `.oc-sdk-select` element is detached) and verify `window.addEventListener`/`window.removeEventListener` counts balance for `'resize'` and `'scroll'` after an opened popup is removed.
- Spying via `spyOn(HTMLElement.prototype, 'focus')` and `spyOn(Element.prototype, 'scrollIntoView')` (restored via `mockRestore()` in `finally`) and asserting `document.activeElement` stays unchanged: zero calls during painting, never-opened-popup `setProjects`, popup-closing-on-disable `setProjects` (spies installed/cleared after opening the popup), `'Unassign'`, and after `onSetCardAssignee` fires on pick (snapshot spy counts inside the `onSetCardAssignee` stub at `onChange` time and assert counts stay unchanged through busy repaint and command resolution).

Run: `bun test tests/assigneePanelSync.test.ts` (expect failures).

- [ ] **Step 2: Extend `setProjects` with in-place `syncAssigneeView` in `src/ui/surfaceRenderer.ts`**

```ts
  setProjects(next: ProjectsState): void {
    if (projectsEqual(this.projects, next)) {
      return;
    }
    const projects = cloneProjects(next.projects);
    this.projects =
      next.status === 'error'
        ? { status: 'error', projects, message: next.message }
        : { status: next.status, projects };
    const view = this.assigneeView;
    const detail = this.detail;
    const state = this.state;
    if (state === undefined || detail === null || detail.mode !== 'view' || view === null) {
      return;
    }
    const card = state.tasks.find((task) => task.id === detail.cardId);
    if (card === undefined) {
      return;
    }
    this.syncAssigneeView(view, card, detail);
  }

  private syncAssigneeView(view: AssigneeView, card: TaskCard, detail: DetailState): void {
    const props = this.buildSelectProps(card, detail);
    if (props.disabled && view.section.querySelector('.oc-sdk-popup') !== null) {
      view.selectHandle.dispose();
      view.selectHandle = mountSelect(view.row, props);
      const unassign = [...view.row.children].find(
        (node) => node.tagName === 'BUTTON' && node.classList.contains('oc-sdk-btn'),
      );
      if (unassign !== undefined) {
        view.row.append(unassign);
      }
    } else {
      view.selectHandle.update({
        options: props.options,
        value: props.value,
        placeholder: props.placeholder,
        disabled: props.disabled,
      });
    }
    for (const node of view.section.querySelectorAll(
      '.card-assignee-current, .card-assignee-status, .card-assignee-host-error, .card-assignee-error',
    )) {
      node.remove();
    }
    this.paintAssigneeNotes(view.section, card, detail);
  }
```

- [ ] **Step 3: Verify `assigneePanelSync` tests + full `bun test` + `typecheck` + `lint`**

1. `bun test tests/assigneePanelSync.test.ts` (0 failures)
2. `bun test` (full suite: 0 failures)
3. `bun run typecheck` (exit 0)
4. `bun run lint` (exit 0)
5. Tick `6.4c` in `tasks.md`.

---

## Group 7: Full Run, Build, Verification, and Commit

### Task 7.1: Full test suite verification

- [ ] **Step 1:** Run `bun test` and confirm every test file passes with 0 failures. Tick `7.1` in `tasks.md`.

### Task 7.2: Format, build, and full check gate

- [ ] **Step 1:** Run `bun run format` (formats modified files cleanly; no config edits or ignore comments).
- [ ] **Step 2:** Run `bun run build` (rebuilds `panel/main.js` and `panel/page.js`).
- [ ] **Step 3:** Run `bun run check` (`format:check`, `lint`, `typecheck`, `test`, `build`, `verify:manifest`) and confirm exit 0. Tick `7.2` in `tasks.md`.

### Task 7.3: Write `apply.md`, `verify.md`, and validate change

**Files:**
- Create: `openspec/changes/kanban-06-card-assignee/apply.md`
- Create: `openspec/changes/kanban-06-card-assignee/verify.md`

- [ ] **Step 1:** Write `openspec/changes/kanban-06-card-assignee/apply.md` recording `Worktree: none (branch kanban-06-card-assignee, no git worktree)`, `Branch: kanban-06-card-assignee`, `Commits Range: none (implementation commit follows)`, red->green task log, `"sessions"` manifest deviation, and the full slice 7/9/10/16/17/19/25 downstream obligations from `design.md`.
- [ ] **Step 2:** Write `openspec/changes/kanban-06-card-assignee/verify.md` recording `openspec validate --all --json` results, task completion summary, pre-merge delta sync state, design coherence spot-check, implementation signal (`Push: N/A — push forbidden`), and full requirement/scenario coverage mapping for `card-assignee`, `board-columns`, `card-editing`, `card-move`, and `card-comments`.
- [ ] **Step 3:** Run `openspec validate kanban-06-card-assignee --json` and `openspec validate --all --json` and confirm valid output. Tick `7.3` in `tasks.md`.

### Task 7.4: Final staging and commit on `kanban-06-card-assignee`

- [ ] **Step 1:** Tick `7.4` (`7.3` is already ticked so `tasks.md` is 100% checked before staging).
- [ ] **Step 2:** Run `git ls-files openspec/changes/kanban-06-card-assignee/.openspec.yaml` (must print the path from Phase B; if empty, stop and ask).
- [ ] **Step 3:** Run `git status --short` and verify nothing dirty exists outside `src`, `tests`, `panel`, `package.json`, and `openspec/changes/kanban-06-card-assignee` (leaving `.cursor/rules/simple-cli-commands.mdc` untracked).
- [ ] **Step 4:** Stage explicit paths excluding `.openspec.yaml` (`git add -- src tests panel package.json openspec/changes/kanban-06-card-assignee ':(exclude)openspec/changes/kanban-06-card-assignee/.openspec.yaml'`), run `git diff --cached --name-only` to verify zero path segments starting with `.`, and commit `feat(kanban-06): add project assignee selection on cards`.
