# Board Filters Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let collaborators filter cards across title/description search, project assignee, and archive visibility (`Show archived` off by default, hiding the `Archived` column until turned on) on both the rail panel and full-screen page, persisted canonically under `kanban-flow.board`.

**Architecture:** `src/domain/board.ts` adds `BoardFilters`, `SetBoardFiltersInput`, `setBoardFilters`, `visibleColumns`, `columnTitle`, `matchesBoardFilters`, and `visibleCardsInColumn` (while `cardsInColumn` stays unfiltered and existing commands preserve `board.filters`). `src/store/boardRepository.ts` strictly validates and canonically serializes optional `filters` with full slice-4/6 backward compatibility. `src/ui/boardReady.ts` exposes `onSetBoardFilters` via the single `applyAndSave` queue, `src/ui/boardFilters.ts` manages the standalone `section.board-filters` SDK view lifecycle, and `src/ui/surfaceRenderer.ts` + `panel/style.css` mount/sync filters in place above `.board-columns`, project visible columns/cards/counts, and place hidden-column `section.card-move` prompts under `#root`.

**Tech Stack:** TypeScript strict (`exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, `noUnusedLocals`, `noUnusedParameters`, `verbatimModuleSyntax`), Bun, `bun:test` with happy-dom, `@openchamber/sdk` (`v2.8.2`) and `@openchamber/sdk/ui`, Biome recommended (`--error-on-warnings`).

## Global Constraints

- Exact error messages: `Project id is required`, `Unknown column: <columnId>`, `Invalid board payload in storage`, `Host is not ready`, `Board is too large for host storage: <bytes> bytes, limit <limit>`.
- Canonical `BoardFilters` omits inactive keys (`search` only when `!== ''`, `assigneeProjectId` only when `trim() !== ''`, `showArchived` only as `true`, key order `search`, `assigneeProjectId`, `showArchived`); when no filter remains active, `setBoardFilters` omits `'filters'` completely via `const { filters: _omitted, ...rest } = board`. Store rejects any unrecognized key, `{}`, `search: ''`, `showArchived: false`, or blank `assigneeProjectId` in `raw.filters` with `'Invalid board payload in storage'`.
- Only `src/ui/boardReady.ts` calls `saveBoard(`, exactly once, with zero `randomUUID` or `toISOString`. `src/ui/surfaceRenderer.ts` contains none of `.get(`, `.set(`, `.delete(`, `saveBoard`, or `scrollIntoView` (pre-existing `focus(` remains only in `openForm`/failed-create/`beginEdit`/`closeDetail` polish helpers; filter mount, search typing, sync, `Clear assignee`, `Show archived`, popup-closed `setProjects`, and popup-disable `setProjects` make zero runtime `focus`/`scrollIntoView` calls). `src/ui/boardFilters.ts`, `src/panel.ts`, and `src/page.ts` contain none of `.get(`, `.set(`, `.delete(`, `saveBoard`, `focus(`, or `scrollIntoView`.
- `src/ui/boardFilters.ts` MUST NOT import `src/ui/surfaceRenderer.ts` and imports `ProjectsState` strictly via `import type` from `../host/projects.ts`. `src/ui/surfaceRenderer.ts` keeps zero matches for case-sensitive `/blocked|done|archived/` (code, strings, and comments included).
- `setBoardFilters` is view state without a card and writes no event-log entry; no search debounce timer, queue cap, or string length limit is added (`no-unapproved-limits.mdc`); no implicit defaults or silent fallbacks (`no-implicit-defaults-fallbacks.mdc`); no `biome-ignore`, `@ts-ignore`, `@ts-expect-error`, `any`, `--no-verify`, or config weakening.
- CSS rules in `panel/style.css` for `.board-filters*`, `.board-columns + .card-move`, and `@media (min-width: 40rem)` `#root:has(> .card-detail)` margins use `var(--board-gap)` / `var(--board-column-width)` / `var(--board-detail-width)` with zero `--[\w-]+\s*:` definitions and zero `px` tokens; `#root` preserves `padding: 12px`.
- One Shell call = one command (PowerShell, no `&&` / `;` / pipelines); typecheck and lint checkpoints run as separate single-command Shell calls after `1.2`, `2.2`, `4.2`, `5.2`, `6.1b`, `6.2`, and `6.3`. `openspec/goals/**` and `openspec/specs/**` are untouched during implementation (`openspec/specs/**` updates happen only in Phase D after `openspec archive` on `master`).

---

## Group 0: Pre-flight

### Task 0.1: Pre-flight branch, status, and baseline suite check

- [ ] **Step 1:** Run `git branch --show-current` (expect `kanban-07-board-filters`).
- [ ] **Step 2:** Run `git log -1 -- openspec/changes/kanban-07-board-filters` (confirm the spec commit exists).
- [ ] **Step 3:** Run `git status --short` (expect only allowed untracked paths `.agents/skills/*`, `.cursor/rules/simple-cli-commands.mdc`, and `openspec/changes/kanban-07-board-filters/.openspec.yaml` — which must never be staged; if any tracked modification or any other untracked file/directory such as `package.json`, `panel/`, `src/`, `tests/`, or `dev/` is present, stop and ask per `green-before-new-work` before creating a branch or touching code).
- [ ] **Step 4:** Run `bun test` (expect 0 failures). Tick `0.1` in `tasks.md`. (`bun run format` is safe only on an otherwise clean tree.)

---

## Group 1: Domain

### Task 1.1: Domain board filter tests (red)

**Files:**
- Create: `tests/boardFiltersDomain.test.ts`

**Interfaces:**
- Consumes: `BOARD_COLUMNS`, `type BoardState`, `type ColumnDefinition`, `type ColumnId`, `type TaskCard`, `addComment`, `cardsInColumn`, `clearCardAssignee`, `createCard`, `createEmptyBoard`, `moveCard`, `setCardAssignee`, `setUserLabel`, `updateCard`, plus new exports `type BoardFilters`, `type SetBoardFiltersInput`, `columnTitle`, `matchesBoardFilters`, `setBoardFilters`, `visibleCardsInColumn`, `visibleColumns` from `src/domain/index.ts`.
- Produces: behavioral unit tests covering `Domain board filter model and projections`, `Empty document`, and `filters` preservation across all 7 existing domain commands.

- [ ] **Step 1: Create `tests/boardFiltersDomain.test.ts`**

```ts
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
    expect(empty).toEqual({ columns: BOARD_COLUMNS, tasks: [] });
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
      comments: [{ author: 'Ann', authorKind: 'human', text: 'secret comment', createdAtIso: 'T1' }],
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
```

- [ ] **Step 2: Run domain tests (expect red)**

Run: `bun test tests/boardFiltersDomain.test.ts` (expect compilation/export failures because `BoardFilters` and filter functions do not exist yet). Tick `1.1` in `tasks.md`.

### Task 1.2: Implement domain filter model and projections (green)

**Files:**
- Modify: `src/domain/board.ts`
- Modify: `src/domain/index.ts`

**Interfaces:**
- Produces in `src/domain/board.ts` & re-exports from `src/domain/index.ts`:
  - `export interface BoardFilters { readonly search?: string; readonly assigneeProjectId?: string; readonly showArchived?: boolean; }`
  - `export interface SetBoardFiltersInput { readonly search?: string; readonly assigneeProjectId?: string | null; readonly showArchived?: boolean; }`
  - `BoardState.readonly filters?: BoardFilters`
  - `export function setBoardFilters(board: BoardState, input: SetBoardFiltersInput): BoardState`
  - `export function visibleColumns(board: BoardState): readonly ColumnDefinition[]`
  - `export function columnTitle(columnId: ColumnId): string`
  - `export function matchesBoardFilters(card: TaskCard, filters: BoardFilters | undefined): boolean`
  - `export function visibleCardsInColumn(board: BoardState, columnId: ColumnId): TaskCard[]`

- [ ] **Step 1: Update `src/domain/board.ts`**

Add `BoardFilters` and `SetBoardFiltersInput`, and add `readonly filters?: BoardFilters;` on `BoardState` (after `userLabel`):

```ts
export interface BoardFilters {
  readonly search?: string;
  readonly assigneeProjectId?: string;
  readonly showArchived?: boolean;
}

export interface SetBoardFiltersInput {
  readonly search?: string;
  readonly assigneeProjectId?: string | null;
  readonly showArchived?: boolean;
}

export interface BoardState {
  readonly columns: readonly ColumnDefinition[];
  readonly tasks: readonly TaskCard[];
  // Optional: unset until explicitly saved by a user.
  readonly userLabel?: string;
  // Optional: non-destructive view filters; omitted when no filter is active.
  readonly filters?: BoardFilters;
}
```

Add `withoutFilters`, `setBoardFilters`, `visibleColumns`, `columnTitle`, private `matchesArchiveFilter` / `matchesSearchFilter` / `matchesAssigneeFilter`, `matchesBoardFilters`, and `visibleCardsInColumn` (keeping `createEmptyBoard`, `cardsInColumn`, and all existing commands intact):

```ts
function withoutFilters(board: BoardState): Omit<BoardState, 'filters'> {
  const { filters: _omitted, ...rest } = board;
  return rest;
}

// Pure command: merges a partial filter patch and omits inactive keys canonically.
export function setBoardFilters(board: BoardState, input: SetBoardFiltersInput): BoardState {
  const search = input.search !== undefined ? input.search : board.filters?.search;
  const rawAssignee =
    input.assigneeProjectId !== undefined
      ? input.assigneeProjectId === null
        ? undefined
        : input.assigneeProjectId
      : board.filters?.assigneeProjectId;
  if (rawAssignee !== undefined && rawAssignee.trim() === '') {
    throw new Error('Project id is required');
  }
  const showArchived =
    input.showArchived !== undefined ? input.showArchived : board.filters?.showArchived;

  const filters: BoardFilters = {
    ...(search !== undefined && search !== '' ? { search } : {}),
    ...(rawAssignee !== undefined ? { assigneeProjectId: rawAssignee } : {}),
    ...(showArchived === true ? { showArchived: true } : {}),
  };

  if (
    filters.search === undefined &&
    filters.assigneeProjectId === undefined &&
    filters.showArchived === undefined
  ) {
    return { ...withoutFilters(board), columns: BOARD_COLUMNS };
  }

  return {
    ...board,
    columns: BOARD_COLUMNS,
    filters,
  };
}

export function visibleColumns(board: BoardState): readonly ColumnDefinition[] {
  if (board.filters?.showArchived === true) {
    return BOARD_COLUMNS;
  }
  return BOARD_COLUMNS.filter((column) => column.id !== 'archived');
}

export function columnTitle(columnId: ColumnId): string {
  const found = BOARD_COLUMNS.find((column) => column.id === columnId);
  if (found === undefined) {
    throw new Error(`Unknown column: ${String(columnId)}`);
  }
  return found.title;
}

function matchesArchiveFilter(card: TaskCard, filters: BoardFilters | undefined): boolean {
  return card.columnId !== 'archived' || filters?.showArchived === true;
}

function matchesSearchFilter(card: TaskCard, filters: BoardFilters | undefined): boolean {
  const search = filters?.search;
  if (search === undefined || search === '') {
    return true;
  }
  const needle = search.toLowerCase();
  return (
    card.title.toLowerCase().includes(needle) || card.description.toLowerCase().includes(needle)
  );
}

function matchesAssigneeFilter(card: TaskCard, filters: BoardFilters | undefined): boolean {
  const projectId = filters?.assigneeProjectId;
  return projectId === undefined || card.assigneeProjectId === projectId;
}

export function matchesBoardFilters(card: TaskCard, filters: BoardFilters | undefined): boolean {
  return (
    matchesArchiveFilter(card, filters) &&
    matchesSearchFilter(card, filters) &&
    matchesAssigneeFilter(card, filters)
  );
}

export function visibleCardsInColumn(board: BoardState, columnId: ColumnId): TaskCard[] {
  if (columnId === 'archived' && board.filters?.showArchived !== true) {
    return [];
  }
  return cardsInColumn(board, columnId).filter((card) => matchesBoardFilters(card, board.filters));
}
```

- [ ] **Step 2: Export from `src/domain/index.ts`**

Add `type BoardFilters`, `columnTitle`, `matchesBoardFilters`, `type SetBoardFiltersInput`, `setBoardFilters`, `visibleCardsInColumn`, and `visibleColumns` in alphabetical order matching existing exports.

- [ ] **Step 3: Verify green + full test suite + typecheck + lint**

1. `bun test tests/boardFiltersDomain.test.ts` (0 failures)
2. `bun test` (0 failures)
3. `bun run typecheck` (exit 0)
4. `bun run lint` (exit 0)
5. Tick `1.2` in `tasks.md`.

---

## Group 2: Store Serialization and Validation

### Task 2.1: Store filter tests (red)

**Files:**
- Create: `tests/boardFiltersStore.test.ts`

**Imports:**
- `describe`, `expect`, `spyOn`, `test` from `'bun:test'`
- `type JsonValue` from `'@openchamber/sdk'`
- `BOARD_COLUMNS`, `type BoardState`, `createEmptyBoard` from `'../src/domain/index.ts'`
- `BOARD_STORAGE_KEY`, `deserializeBoardState`, `loadBoard`, `saveBoard`, `serializeBoardState` from `'../src/store/index.ts'`
- `fakeHost` from `'./support/host.ts'`

- [ ] **Step 1: Create `tests/boardFiltersStore.test.ts`**

Define exact canonical fixture constants for byte-identical round-trip checks:
```ts
const SLICE_4_JSON = JSON.stringify({
  tasks: [
    {
      id: 'c1',
      title: 'T',
      description: 'D',
      columnId: 'todo',
      createdAtIso: '2026-12-04T00:00:00.000Z',
      updatedAtIso: '2026-12-04T00:00:00.000Z',
    },
  ],
});

const SLICE_6_JSON = JSON.stringify({
  tasks: [
    {
      id: 'c2',
      title: 'A',
      description: '',
      columnId: 'todo',
      createdAtIso: '2026-12-04T00:00:00.000Z',
      updatedAtIso: '2026-12-04T00:00:00.000Z',
      comments: [
        { author: 'Ann', authorKind: 'human', text: 'hi', createdAtIso: '2026-12-04T00:01:00.000Z' },
      ],
      assigneeProjectId: 'p1',
    },
  ],
  userLabel: 'Ann',
});
```

Cover:
- Valid round trip `{ tasks: [], userLabel: 'Ann', filters: { showArchived: true, assigneeProjectId: ' p1 ', search: '  hi ' } }`: preserves `'  hi '`, `' p1 '`, `true`; top-level keys `['tasks', 'userLabel', 'filters']`; filter keys `['search', 'assigneeProjectId', 'showArchived']`.
- `{ tasks: [], filters: { showArchived: true } }` retains `{ columns: BOARD_COLUMNS, tasks: [], filters: { showArchived: true } }`; `{ tasks: [] }` returns `createEmptyBoard()` without `'filters'`.
- Slice 4 & Slice 6 payloads without `filters` stay byte-identical (`JSON.stringify(serializeBoardState(deserializeBoardState(JSON.parse(raw) as JsonValue))) === raw` for both `SLICE_4_JSON` and `SLICE_6_JSON`) and `loadBoard` makes 0 `storage.set` calls (`spyOn(fake.host.storage, 'set')` === 0).
- Malformed `raw.filters` values (`null`, `[]`, `'x'`, `{}`, `{ unknown: 1 }`, `{ unknown: 1, showArchived: true }`, `{ search: '' }`, `{ search: 12 }`, `{ assigneeProjectId: '' }`, `{ assigneeProjectId: '   ' }`, `{ assigneeProjectId: null }`, `{ showArchived: false }`, `{ showArchived: 'true' }`, `{ showArchived: 1 }`) throw `'Invalid board payload in storage'`.
- Validation check order: malformed task (including malformed `assigneeProjectId`) + malformed `filters` throws `'Invalid task record: malformed fields'` first.
- In-memory `serializeBoardState` on `{ columns: BOARD_COLUMNS, tasks: [], filters: { search: '', showArchived: false } }` omits `'filters'`; `{ columns: BOARD_COLUMNS, tasks: [], filters: { assigneeProjectId: '   ' } }` throws `'Invalid board payload in storage'` and `saveBoard` rejects without calling `storage.set`.
- Oversize `saveBoard` rejects with `/^Board is too large for host storage: \d+ bytes, limit 65536$/` without calling `storage.set`; oversize valid `loadBoard` returns tasks and `filters` without throwing.

- [ ] **Step 2: Run store tests (expect red)**

Run: `bun test tests/boardFiltersStore.test.ts` (expect failures on `filters` round-trip, strict validation, and blank in-memory serialize). Tick `2.1` in `tasks.md`.

### Task 2.2: Implement store filter validation and serialization (green)

**Files:**
- Modify: `src/store/boardRepository.ts`

- [ ] **Step 1: Add module-private `parseBoardFilters` and `serializeBoardFilters` in `src/store/boardRepository.ts`**

Import `type BoardFilters` from `'../domain/index.ts'`, declare allowed key guard + `parseBoardFilters`:

```ts
const FILTER_KEYS = new Set<string>(['search', 'assigneeProjectId', 'showArchived']);

function parseBoardFilters(raw: unknown): BoardFilters {
  if (!isRecord(raw)) {
    throw new Error('Invalid board payload in storage');
  }
  const keys = Object.keys(raw);
  if (keys.length === 0 || keys.some((key) => !FILTER_KEYS.has(key))) {
    throw new Error('Invalid board payload in storage');
  }

  let search: string | undefined;
  if ('search' in raw) {
    if (typeof raw.search !== 'string' || raw.search === '') {
      throw new Error('Invalid board payload in storage');
    }
    search = raw.search;
  }

  let assigneeProjectId: string | undefined;
  if ('assigneeProjectId' in raw) {
    if (typeof raw.assigneeProjectId !== 'string' || raw.assigneeProjectId.trim() === '') {
      throw new Error('Invalid board payload in storage');
    }
    assigneeProjectId = raw.assigneeProjectId;
  }

  let showArchived: boolean | undefined;
  if ('showArchived' in raw) {
    if (raw.showArchived !== true) {
      throw new Error('Invalid board payload in storage');
    }
    showArchived = true;
  }

  return {
    ...(search === undefined ? {} : { search }),
    ...(assigneeProjectId === undefined ? {} : { assigneeProjectId }),
    ...(showArchived === undefined ? {} : { showArchived }),
  };
}
```

In `deserializeBoardState`, after `userLabel`:

```ts
  let filters: BoardFilters | undefined;
  if ('filters' in raw) {
    filters = parseBoardFilters(raw.filters);
  }

  return {
    columns: BOARD_COLUMNS,
    tasks,
    ...(userLabel === undefined ? {} : { userLabel }),
    ...(filters === undefined ? {} : { filters }),
  };
```

Add `serializeBoardFilters(filters: BoardFilters): JsonValue | undefined` and wire into `serializeBoardState`:

```ts
function serializeBoardFilters(filters: BoardFilters): JsonValue | undefined {
  if (filters.assigneeProjectId !== undefined && filters.assigneeProjectId.trim() === '') {
    throw new Error('Invalid board payload in storage');
  }
  const normalized: Record<string, JsonValue> = {
    ...(filters.search === undefined || filters.search === '' ? {} : { search: filters.search }),
    ...(filters.assigneeProjectId === undefined
      ? {}
      : { assigneeProjectId: filters.assigneeProjectId }),
    ...(filters.showArchived === true ? { showArchived: true } : {}),
  };
  return Object.keys(normalized).length === 0 ? undefined : normalized;
}
```

In `serializeBoardState`, keep the existing `tasks: state.tasks.map(...)` block unchanged; add only `serializedFilters` before `return` and `...(serializedFilters === undefined ? {} : { filters: serializedFilters })` after `userLabel`:

```ts
  const serializedFilters =
    state.filters === undefined ? undefined : serializeBoardFilters(state.filters);
  return {
    tasks: existingTasksSerialization,
    ...(state.userLabel === undefined ? {} : { userLabel: state.userLabel }),
    ...(serializedFilters === undefined ? {} : { filters: serializedFilters }),
  };
```

- [ ] **Step 2: Verify green + full test suite + typecheck + lint**

1. `bun test tests/boardFiltersStore.test.ts` (0 failures)
2. `bun test` (0 failures)
3. `bun run typecheck` (exit 0)
4. `bun run lint` (exit 0)
5. Tick `2.2` in `tasks.md`.

---

## Group 3: Test Support

### Task 3.1: Add filter helpers and scope existing card-assignee select queries

**Files:**
- Modify: `tests/support/dom.ts`
- Modify: `tests/support/host.ts`
- Modify: `tests/support/panel.ts`
- Modify: `tests/assigneePanelSync.test.ts`

Note: `bun run typecheck` stays knowingly red after `3.1` until `4.2` adds `onSetBoardFilters` to `BoardHandlers`.

- [ ] **Step 1: Update `tests/support/dom.ts`**

Add `ALL_ZERO_HEADINGS` with the 8 headings (`ZERO_HEADINGS` keeps 8 headings until `6.0` flips it to the 7 default headings) and add `onSetBoardFilters` to `UNUSED_HANDLERS`:

```ts
export const ALL_ZERO_HEADINGS = [
  'Triage 0',
  'To Do 0',
  'Ready 0',
  'Running 0',
  'Blocked 0',
  'Review 0',
  'Done 0',
  'Archived 0',
];

export const UNUSED_HANDLERS: BoardHandlers = {
  onCreateCard: () => Promise.reject(new Error('unused')),
  onUpdateCard: () => Promise.reject(new Error('unused')),
  onMoveCard: () => Promise.reject(new Error('unused')),
  onAddComment: () => Promise.reject(new Error('unused')),
  onSetUserLabel: () => Promise.reject(new Error('unused')),
  onSetCardAssignee: () => Promise.reject(new Error('unused')),
  onClearCardAssignee: () => Promise.reject(new Error('unused')),
  onSetBoardFilters: () => Promise.reject(new Error('unused')),
  onOpenUrl: () => Promise.reject(new Error('unused')),
};
```

- [ ] **Step 2: Update `tests/support/host.ts`**

Import `type BoardFilters` from `'../../src/domain/index.ts'` and export:

```ts
export function boardWithFilters(filters: BoardFilters, ...tasks: TaskCard[]): BoardState {
  return { columns: BOARD_COLUMNS, tasks, filters };
}
```

- [ ] **Step 3: Update `tests/support/panel.ts`**

Add filter helpers strictly scoped under `section.board-filters`:

```ts
export function filterSection(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>('section.board-filters');
}

export function searchInput(root: HTMLElement): HTMLInputElement {
  const node = root.querySelector<HTMLInputElement>(
    'section.board-filters .board-filters-search input.oc-sdk-input',
  );
  if (!node) {
    throw new Error('filter search input missing');
  }
  return node;
}

export function searchClearButton(root: HTMLElement): HTMLButtonElement {
  const node = root.querySelector<HTMLButtonElement>(
    'section.board-filters .board-filters-search button.oc-sdk-search-clear',
  );
  if (!node) {
    throw new Error('filter search clear button missing');
  }
  return node;
}

export function setSearch(root: HTMLElement, value: string): void {
  const input = searchInput(root);
  input.value = value;
  input.dispatchEvent(inputEvent());
}

export function filterAssigneeTrigger(root: HTMLElement): HTMLButtonElement {
  const node = root.querySelector<HTMLButtonElement>(
    'section.board-filters .board-filters-assignee button.oc-sdk-trigger',
  );
  if (!node) {
    throw new Error('filter assignee trigger missing');
  }
  return node;
}

export function filterAssigneeTriggerText(root: HTMLElement): string {
  return (
    root.querySelector(
      'section.board-filters .board-filters-assignee button.oc-sdk-trigger .oc-sdk-trigger-value',
    )?.textContent ?? ''
  );
}

export function openFilterAssignee(root: HTMLElement): void {
  if (root.querySelector('section.board-filters .oc-sdk-popup') === null) {
    filterAssigneeTrigger(root).click();
  }
}

export function filterAssigneeOptionLabels(root: HTMLElement): string[] {
  return [
    ...root.querySelectorAll('section.board-filters [role="option"] > .oc-sdk-option-label'),
  ].map((node) => node.textContent ?? '');
}

export function pickFilterAssignee(root: HTMLElement, projectId: string): void {
  openFilterAssignee(root);
  const labelId = root.querySelector('section.board-filters .oc-sdk-field-label')?.id ?? '';
  if (!labelId.endsWith('-label')) {
    throw new Error(`filter assignee select label id unexpected: ${labelId}`);
  }
  const uid = labelId.slice(0, -'-label'.length);
  const targetId = `${uid}-${projectId}`;
  const option = [
    ...root.querySelectorAll<HTMLButtonElement>('section.board-filters [role="option"]'),
  ].find((node) => node.id === targetId);
  if (!option) {
    throw new Error(`filter assignee option missing: ${projectId}`);
  }
  option.click();
}

export function clearAssigneeFilterButton(root: HTMLElement): HTMLButtonElement | null {
  return (
    [
      ...root.querySelectorAll<HTMLButtonElement>(
        'section.board-filters .board-filters-assignee button',
      ),
    ]
      .filter((node) => node.closest('.oc-sdk-select') === null)
      .find((node) => node.textContent === 'Clear assignee') ?? null
  );
}

export function showArchivedSwitch(root: HTMLElement): HTMLButtonElement {
  const node = root.querySelector<HTMLButtonElement>(
    'section.board-filters .board-filters-archived button[role="switch"]',
  );
  if (!node) {
    throw new Error('Show archived switch missing');
  }
  return node;
}

export function filterErrorText(root: HTMLElement): string | null {
  return root.querySelector('section.board-filters .board-filters-error')?.textContent ?? null;
}

export function filterHostErrorText(root: HTMLElement): string | null {
  return (
    root.querySelector('section.board-filters .board-filters-host-error')?.textContent ?? null
  );
}

export function filterCurrentText(root: HTMLElement): string | null {
  return (
    root.querySelector('section.board-filters .board-filters-assignee-current')?.textContent ?? null
  );
}
```

- [ ] **Step 4: Scope `tests/assigneePanelSync.test.ts` lines 277–313**

Change all six `watchFocusoutRemoval(root.querySelector('.oc-sdk-select'))` calls at lines 277, 283, 290, 297, 305, and 313 to:

```ts
watchFocusoutRemoval(assigneeSection(root)?.querySelector('.oc-sdk-select') ?? null)
```

- [ ] **Step 5: Format helpers and run full test suite**

1. Run `bun run format` (formats updated helpers to match `lineWidth: 100`).
2. Run `bun test` (expect 0 failures). Tick `3.1` in `tasks.md`.

---

## Group 4: Board Filter Commands

### Task 4.1: Filter command tests (red)

**Files:**
- Create: `tests/boardFiltersCommand.test.ts`

**Imports:**
- `beforeAll`, `describe`, `expect`, `spyOn`, `test` from `'bun:test'`
- `type JsonValue` from `'@openchamber/sdk'`
- `type BoardState` from `'../src/domain/index.ts'`
- `BOARD_STORAGE_KEY`, `deserializeBoardState`, `serializeBoardState` from `'../src/store/index.ts'`
- `createBoardReady` from `'../src/ui/boardReady.ts'`
- `SurfaceRenderer` from `'../src/ui/surfaceRenderer.ts'`
- `headings`, `installDom`, `rootWithId`, `settle` from `'./support/dom.ts'`
- `boardOf`, `boardWithFilters`, `counterDeps`, `deferred`, `fakeHost`, `rendererSpy`, `seedCard` from `'./support/host.ts'`
- `mountBoard` from `'./support/panel.ts'`

- [ ] **Step 1: Create `tests/boardFiltersCommand.test.ts`**

Cover:
- `onSetBoardFilters({ assigneeProjectId: 'p1' })` patches board with `filters: { search: 'bug' }` and card `a`, writing once under `kanban-flow.board` with `filters: { search: 'bug', assigneeProjectId: 'p1' }`, card `a` intact, 0 `storage.delete` calls (asserted via `spyOn(fake.host.storage, 'delete')` with `toHaveBeenCalledTimes(0)`), and only `kanban-flow.board` in `store.keys()`.
- Idempotent repeats (`onSetBoardFilters({})`, `onSetBoardFilters({ assigneeProjectId: 'p1' })`) still call `storage.set` once each and advance the load token (observed via deferred `ready(host)` paint suppression).
- Concurrent panel/page patches: panel saves `{ search: 'alpha' }`, page (mounted before panel save) calls `onSetBoardFilters({ showArchived: true })` -> stored board holds `{ search: 'alpha', showArchived: true }`.
- Failures (read reject, `{ assigneeProjectId: '   ' }` -> `'Project id is required'`, oversize `Board is too large for host storage: <bytes> bytes, limit 65536`, write reject): check load token stays unchanged strictly via paint behavior (start `ready(host)` with deferred `storage.get`, run failing `onSetBoardFilters`, resolve deferred `storage.get` and verify it STILL paints), `storage.set` called 0 times on read/domain/oversize failures and 1 time on write failure, and immediate follow-up `onSetBoardFilters` / `onCreateCard` succeeds and saves.
- Queue serialization: queue `onCreateCard` and `onSetBoardFilters` concurrently (`fake.nextSet` holding create) -> `onSetBoardFilters` reads after create writes so both persist.
- Both `panel` and `page` entries call `onSetBoardFilters` identically; `src/ui/boardReady.ts` matches `saveBoard\(` exactly once.

- [ ] **Step 2: Run command tests (expect red)**

Run: `bun test tests/boardFiltersCommand.test.ts` (behavioral tests fail because `onSetBoardFilters` is not implemented yet; `saveBoard(` source check passes). Tick `4.1` in `tasks.md`.

### Task 4.2: Implement `onSetBoardFilters` handler (green)

**Files:**
- Modify: `src/ui/surfaceRenderer.ts`
- Modify: `src/ui/boardReady.ts`

- [ ] **Step 1: Add `onSetBoardFilters` to `BoardHandlers` in `src/ui/surfaceRenderer.ts`**

Import `type SetBoardFiltersInput` from `'../domain/index.ts'` and add to `BoardHandlers`:

```ts
  onSetBoardFilters(input: SetBoardFiltersInput): Promise<BoardState>;
```

- [ ] **Step 2: Wire `onSetBoardFilters` in `src/ui/boardReady.ts`**

Import `setBoardFilters` from `'../domain/index.ts'` and add to `handlers`:

```ts
    onSetBoardFilters: (input) => applyAndSave((board) => setBoardFilters(board, input)),
```

- [ ] **Step 3: Verify green + full test suite + typecheck + lint**

1. `bun test tests/boardFiltersCommand.test.ts` (0 failures)
2. `bun test` (0 failures)
3. `bun run typecheck` (exit 0)
4. `bun run lint` (exit 0)
5. Tick `4.2` in `tasks.md`.

---

## Group 5: Filter Bar Styles and `surfaceRenderer` Source Guards

### Task 5.1: CSS and `surfaceRenderer.ts` purity guard tests (red)

**Files:**
- Create: `tests/boardFiltersStyles.test.ts`

**Imports:**
- `describe`, `expect`, `test` from `'bun:test'`
- `declarationsOf` from `'./support/panel.ts'`

- [ ] **Step 1: Create `tests/boardFiltersStyles.test.ts`**

Use `declarationsOf` on `panel/style.css` to assert every `.board-filters*`, `.board-columns + .card-move`, and `#root:has(> .card-detail)` rule block contains its declarations, zero `--[\w-]+\s*:`, and zero `'px'` (separately verifying `#root` preserves `padding: 12px`):
- `.board-filters`: `display: flex`, `flex-direction: column`, `gap: var(--board-gap)`, `margin-bottom: var(--board-gap)`, `min-width: 0`
- `.board-filters-controls`: `display: flex`, `flex-wrap: wrap`, `align-items: flex-end`, `gap: var(--board-gap)`, `min-width: 0`
- `.board-filters-search`: `flex: 0 1 var(--board-column-width)`, `min-width: 0`
- `.board-filters-assignee`: `display: flex`, `flex-wrap: wrap`, `align-items: flex-end`, `gap: var(--board-gap)`, `min-width: 0`
- `.board-filters-archived`: `display: flex`, `align-items: center`, `min-width: 0`
- `.board-filters-assignee-current`, `.board-filters-status`: `min-width: 0`, `overflow-wrap: anywhere`
- `.board-filters-host-error`: `min-width: 0`, `overflow-wrap: anywhere`, `color: var(--oc-error-text)`
- `.board-filters-error`: `min-width: 0`, `overflow-wrap: anywhere`, `white-space: pre-line`, `color: var(--oc-error-text)`
- `.board-columns + .card-move`: `margin-top: var(--board-gap)`
- `#root:has(> .card-detail) > .board-filters` and `#root:has(> .card-detail) > .card-move`: `margin-inline-end: var(--board-detail-width)`
Separately assert: `#root` preserves `padding: 12px`.

Check `src/ui/surfaceRenderer.ts` contains zero matches for case-sensitive `/blocked|done|archived/`, `.get(`, `.set(`, `.delete(`, `saveBoard`, or `scrollIntoView` (`focus(` is permitted only in the existing polish helpers of `surfaceRenderer.ts`).

- [ ] **Step 2: Run style & source tests (expect CSS red)**

Run: `bun test tests/boardFiltersStyles.test.ts` (CSS rules fail; `surfaceRenderer.ts` guards pass). Tick `5.1` in `tasks.md`.

### Task 5.2: Add filter bar styles to `panel/style.css` (green)

**Files:**
- Modify: `panel/style.css`

- [ ] **Step 1: Extend the `@media (min-width: 40rem)` drawer margin block and append filter and root move-prompt styles to `panel/style.css`**

Inside `@media (min-width: 40rem)` (replacing `#root:has(> .card-detail) > .board-columns`):

```css
@media (min-width: 40rem) {
  #root:has(> .card-detail) > .board-filters,
  #root:has(> .card-detail) > .board-columns,
  #root:has(> .card-detail) > .card-move {
    margin-inline-end: var(--board-detail-width);
  }
}
```

And append:

```css
.board-filters {
  display: flex;
  flex-direction: column;
  gap: var(--board-gap);
  margin-bottom: var(--board-gap);
  min-width: 0;
}

.board-filters-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--board-gap);
  min-width: 0;
}

.board-filters-search {
  flex: 0 1 var(--board-column-width);
  min-width: 0;
}

.board-filters-assignee {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--board-gap);
  min-width: 0;
}

.board-filters-archived {
  display: flex;
  align-items: center;
  min-width: 0;
}

.board-filters-assignee-current,
.board-filters-status,
.board-filters-host-error {
  min-width: 0;
  overflow-wrap: anywhere;
}

.board-filters-host-error,
.board-filters-error {
  color: var(--oc-error-text);
}

.board-filters-error {
  min-width: 0;
  overflow-wrap: anywhere;
  white-space: pre-line;
}

.board-columns + .card-move {
  margin-top: var(--board-gap);
}
```

- [ ] **Step 2: Verify green + full test suite + typecheck + lint**

1. `bun test tests/boardFiltersStyles.test.ts` (0 failures)
2. `bun test` (0 failures)
3. `bun run typecheck` (exit 0)
4. `bun run lint` (exit 0)
5. Tick `5.2` in `tasks.md`.

---

## Group 6: Filter Bar UI, Column Projections, and Async Lifecycle

### Task 6.0: Sweep 8-column expectations, update `ZERO_HEADINGS` and impacted suites (red)

Run `rg -n "toHaveLength\(8\)|length: 8|ZERO_HEADINGS|Archived 0|eight" tests` first so every existing 8-column test on `master` (`7e6970b`) is covered.

**Files:**
- Modify: `tests/support/dom.ts`
- Modify: `tests/surface.test.ts`
- Modify: `tests/createCard.test.ts`
- Modify: `tests/commentPanel.test.ts`
- Modify: `tests/assigneePanel.test.ts`
- Modify: `tests/movePrompt.test.ts`
- Modify: `tests/boardPolish.test.ts`
- Modify: `tests/boardAccess.test.ts`

- [ ] **Step 1: Update `tests/support/dom.ts`**

Remove `'Archived 0'` from `ZERO_HEADINGS` (7 default headings `Triage 0` through `Done 0`), leaving `ALL_ZERO_HEADINGS` with all 8 headings.

- [ ] **Step 2: Update `tests/surface.test.ts`**

- Rename `'paints eight zero headings and eight plus buttons only'` -> `'paints seven default headings, three filter buttons, and seven plus buttons'`; call `renderer.setProjects({ status: 'ready', projects: [] })` BEFORE `renderer.renderBoard(createEmptyBoard(), UNUSED_HANDLERS)`, expect `.board-column` length `7`, `buttonTexts(root)` (`.board-column-header button`) equal `Array.from({ length: 7 }, () => '+')`, `[...root.querySelectorAll('section.board-filters button')].map((n) => n.textContent)` equal `['', 'No projects available', 'Show archived']`, `root.querySelectorAll('nav.board-switcher button')` length `7`, and `filterSection(root)` present above `nav.board-switcher` and `.board-columns`.
- Lines 58–71: expect the 7 column ids `'triage'` through `'done'` by default, and add `showArchived: true` assertion verifying all 8 column ids including `'archived'`.
- Lines 87–96: update default headings to 7 entries (`'Triage 1'`..`'Done 0'`), plus add `Count without card nodes` checks with `filters: { search: 'missing' }` (matching `ZERO_HEADINGS`) and `filters: { showArchived: true }` (`Archived 0` present alongside `Triage 1`, `To Do 1000`, and `filters: { search: 'missing', showArchived: true }` matching `ALL_ZERO_HEADINGS`).
- Line 131: `expect(headings(root)).toHaveLength(7)`.
- `renderError` + pending load (`board ready`): verify `root.querySelector('section.board-filters')` is `null` before load settles and after `renderError` / `clear`.
- Lines 351–353: default length `7`, and add `filters: { showArchived: true }` run verifying length `8` on `.board-column` and `headings(root)`.
- `card order on both surfaces`: add a `filters: { search: 'task' }` run with titles `'Task Late'`, `'Task Early'`, `'Task High'` verifying order `['high', 'early', 'late']`.

- [ ] **Step 3: Update `tests/createCard.test.ts`**

- Lines 337–346: remove `'Archived 0'` from the inline 8-heading literal (`headings(root)` equals `ZERO_HEADINGS`).
- `'mounts only the allowed controls'` (`createCard.test.ts`): `expect(all.filter((label) => label === '+')).toHaveLength(7)`; keep `expect(inside('div.card-detail-move')).toEqual(['Choose column'])`; update `expect(inside('nav.board-switcher')).toHaveLength(7)`; check `filterSection(root)` buttons via `expect(inside('section.board-filters')).toEqual(['', 'No projects available', 'Show archived'])`; update default totals to `26` (unlabeled, unassigned), `27` (labeled, unassigned), `27` (unlabeled, assigned), `28` (labeled, assigned); add explicit `Empty board has eight plus buttons` check on a clean `new SurfaceRenderer(rootWithId())` calling `renderBoard(boardWithFilters({ showArchived: true }), UNUSED_HANDLERS)` and asserting `.board-column-header button` has 8 `'+'` buttons and `nav.board-switcher button` has 8 buttons (19 total with 3 filter buttons); add `showArchived: true` full-controls case (`+2` -> `28`); add `filters.assigneeProjectId` case (after mounting `mountBoard(fake, counterDeps())` from `tests/support/panel.ts`, opening form via `plus(root, 'ready').click()`, `cardNode(root, 'a').click()`, `panelButton(root, 'Move to Done').click()`, repaint via `renderer.renderBoard(boardWithFilters({ assigneeProjectId: 'p1' }, seedCard('a', 'todo'), seedCard('b', 'done')), UNUSED_HANDLERS)` and verify `button.textContent === 'Clear assignee'` appears (`27` total), `a` is hidden from `.board-columns`, and both `section.card-detail` and `section.card-move` stay open); verify `section.board-filters` stays mounted in edit mode.
- Add `Create a card` filtered-out test using `mount(fake)` with stored `filters: { assigneeProjectId: 'p1' }`: create `'Write spec'` in `'todo'`, verify form closes, `To Do 0` stays in heading, `cardIds(root, 'todo')` is `[]`, and `deserializeBoardState(fake.sets.at(-1)?.value)` holds `'Write spec'` plus `filters: { assigneeProjectId: 'p1' }`.
- Line 652: `expect(headings(root)).toHaveLength(7)`.

- [ ] **Step 4: Update `tests/commentPanel.test.ts` and `tests/assigneePanel.test.ts`**

- `tests/commentPanel.test.ts` (line 118 `'empty board paints only the eight plus buttons and no comment control'`): rename to `'empty board paints filter bar and seven plus buttons only'`, expect `[...h.root.querySelectorAll('.board-column-header button')].map((node) => node.textContent)` to equal `Array.from({ length: 7 }, () => '+')`, `section.board-filters button` labels `['', 'Loading projects...', 'Show archived']`, and `nav.board-switcher button` length `7`.
- `tests/assigneePanel.test.ts` (line 32 `'empty board paints eight plus buttons only...'`): rename `'eight plus buttons'` to `'filter bar and seven plus buttons'`, expect `[...empty.root.querySelectorAll('.board-column-header button')].map((node) => node.textContent)` to equal `Array.from({ length: 7 }, () => '+')`, `section.board-filters button` labels `['', 'All projects', 'Show archived']`, and `nav.board-switcher button` length `7`, while keeping the `populatedCard` `.board-card-assignee` check intact.

- [ ] **Step 5: Update `tests/movePrompt.test.ts`, `tests/boardPolish.test.ts`, and `tests/boardAccess.test.ts`**

Import `type BoardFilters` from `'../src/domain/index.ts'` and `boardWithFilters` from `'./support/host.ts'`, then define `setupWithFilters(filters: BoardFilters | undefined, ...tasks: TaskCard[])` right above `setup` in `tests/movePrompt.test.ts`:
```ts
function setup(...tasks: TaskCard[]): Harness {
  return setupWithFilters(undefined, ...tasks);
}
```
where `setupWithFilters` renders `filters === undefined ? boardOf(...tasks) : boardWithFilters(filters, ...tasks)`.
- In `CONFIRMED` loop: call `setupWithFilters(columnId === 'archived' ? { showArchived: true } : undefined, seedCard('a', 'todo'))`.
- In `describe('replacing and blocking')` tests `'a prompt is replaced by another prompt without a write'` and `'a prompt that shows an error is replaced by a prompt without it'` (both call `dropCard(..., 'archived')`): replace `setup(...)` with `setupWithFilters({ showArchived: true }, seedCard('a', 'todo'), seedCard('b', 'todo'))`. Run `rg "dropCard\(.*'archived'" tests` and confirm 0 calls drop on `'archived'` without `{ showArchived: true }`.
- Add test `Move to Archived mounts prompt in root when archive hidden and migrates when showArchived toggles`: open detail for `'a'`, click `Move to Archived` -> assert `movePrompt(h.root)?.parentElement === h.root` between `.board-columns` and `section.card-detail` with text `'Move "a" to Archived?'`; click `Close` -> assert `movePrompt(h.root)` is last child of `#root` right after `.board-columns`; call `h.renderer.renderBoard(boardWithFilters({ showArchived: true }, seedCard('a', 'todo')), h.handlers)` -> assert `movePrompt(h.root)?.parentElement === columnNode(h.root, 'archived')`; repaint back without `filters` -> assert `movePrompt(h.root)?.parentElement === h.root`; confirm `Move` -> assert `onMoveCard('a', 'archived')` called once and resolves cleanly.
- `tests/boardPolish.test.ts` (line 240): rename `'board with no tasks still has eight columns'` -> `'board with no tasks has seven default columns and eight when showArchived is enabled'`, expecting `7` `section.board-column` elements on `boardOf()` and `8` on `boardWithFilters({ showArchived: true })`.
- `tests/boardAccess.test.ts` (`describe('column switcher')`, lines 101–120): update `'paints one button per column with its card count'` to expect the 7 default switcher buttons (`'Triage 0'`, `'To Do 2'`, `'Ready 0'`, `'Running 0'`, `'Blocked 0'`, `'Review 0'`, `'Done 1'`), plus verify `boardWithFilters({ showArchived: true }, ...)` mounts all 8 buttons (`'Archived 0'` included) and `boardWithFilters({ search: 'Alpha' }, seedCard('a', 'todo', 'Alpha'), seedCard('b', 'todo', 'Beta'))` paints `'To Do 1'` on both the heading and switcher button.

- [ ] **Step 6: Run impacted tests (expect red)**

Run: `bun test tests/surface.test.ts tests/createCard.test.ts tests/commentPanel.test.ts tests/assigneePanel.test.ts tests/movePrompt.test.ts tests/boardPolish.test.ts tests/boardAccess.test.ts` (observe failures). Tick `6.0` in `tasks.md`.

### Task 6.1a: Filter source & static UI tests (red)

**Files:**
- Create: `tests/boardFiltersSource.test.ts`
- Create: `tests/boardFiltersPanel.test.ts`

**Imports:**
- `tests/boardFiltersSource.test.ts`: `describe`, `expect`, `test` from `'bun:test'`.
- `tests/boardFiltersPanel.test.ts` (Part 1 static imports — import ONLY symbols actively referenced in Part 1 so `noUnusedLocals` and Biome `noUnusedImports` pass at `6.1b`; `6.2`/`6.3` add the rest): `beforeAll`, `describe`, `expect`, `test` from `'bun:test'`; `SurfaceRenderer` from `'../src/ui/surfaceRenderer.ts'`; `ALL_ZERO_HEADINGS`, `headings`, `installDom`, `rootWithId`, `UNUSED_HANDLERS`, `ZERO_HEADINGS` from `'./support/dom.ts'`; `boardOf`, `boardWithFilters`, `seedCard` from `'./support/host.ts'`; `cardNode`, `clearAssigneeFilterButton`, `columnNode`, `filterAssigneeOptionLabels`, `filterAssigneeTrigger`, `filterAssigneeTriggerText`, `filterCurrentText`, `filterErrorText`, `filterHostErrorText`, `filterSection`, `movePrompt`, `openFilterAssignee`, `panelButton`, `searchInput`, `showArchivedSwitch` from `'./support/panel.ts'`. (Part 1 asserts `filterErrorText(root)` is `null`, `filterAssigneeTrigger(root).disabled`, and `searchInput(root)` value/label; Part 2 adds `searchClearButton` and `panelField`.)

- [ ] **Step 1: Create `tests/boardFiltersSource.test.ts`**

Assert:
- `src/ui/boardFilters.ts` does not contain `'surfaceRenderer'`; imports `ProjectsState` strictly via `import type` from `'../host/projects.ts'` (never `'../host/index.ts'`); contains none of `.get(`, `.set(`, `.delete(`, `saveBoard`, `focus(`, `scrollIntoView`, `startSession`, `openSession`, `listProjects`, `listWorktrees`, `listSessions`.
- `src/ui/surfaceRenderer.ts` contains `import` lines including both `columnTitle` and `moveNeedsConfirmation` from `'../domain/index.ts'` (`Source stays clean`).
- `src/panel.ts` and `src/page.ts` contain none of `.get(`, `.set(`, `.delete(`, `saveBoard`, `focus(`, `scrollIntoView`.

- [ ] **Step 2: Create `tests/boardFiltersPanel.test.ts` (part 1 — static render, projections, forms/details/prompts)**

In part 1, always call `renderer.setProjects(...)` BEFORE `renderer.renderBoard(...)`, and drive filter changes via `renderer.renderBoard(boardWithFilters(...), ...)`:
- `section.board-filters` is `#root`'s first child before `nav.board-switcher` and `.board-columns`; absent before `renderBoard`, removed on `clear()` (`root.innerHTML === ''`) and `renderError()`.
- Exact child class sequence of `section.board-filters` (`['board-filters-controls', ...notes]`) and `div.board-filters-controls` (`['board-filters-search', 'board-filters-assignee', 'board-filters-archived']`); distinct select labels `'Filter by assignee'` vs card `'Assignee'`.
- All 5 select placeholders (`'Loading projects...'`, `'Projects unavailable'`, `'No projects available'`, `'All projects'`, `'Select project'`), verbatim `options`, disabled state when `options.length === 0`, `Clear assignee` + `div.board-filters-assignee-current` (`'Filtered project: missing'`) visibility, retained non-empty `loading`/`error` status notes, `Show archived` `aria-checked`.
- Default 7 columns vs `showArchived: true` 8 columns (both `.board-column` and `nav.board-switcher` buttons); `visibleCardsInColumn` ordering and counts; raw Markdown `description` search match without comment match.
- Non-busy create form on `archived` dropped cleanly on repaint when `showArchived` turns off; open `section.card-detail` stays mounted when `renderBoard` filter hides its card; root `section.card-move` mounts after `.board-columns` when target column hidden and migrates inside column when shown.

- [ ] **Step 3: Run tests (expect red)**

Run: `bun test tests/boardFiltersSource.test.ts tests/boardFiltersPanel.test.ts` (expect failures because `src/ui/boardFilters.ts` and renderer integration do not exist yet). Tick `6.1a` in `tasks.md`.

### Task 6.1b: Implement `src/ui/boardFilters.ts` and static filter/projection wiring in `src/ui/surfaceRenderer.ts` (green)

**Files:**
- Create: `src/ui/boardFilters.ts`
- Modify: `src/ui/surfaceRenderer.ts`

**Interfaces:**
- Produces in `src/ui/boardFilters.ts`:
  - `BoardFiltersErrors`, `BoardFiltersUi`, `BoardFiltersCallbacks`, `BoardFiltersView`
  - `mountBoardFilters(root, state, projects, ui, callbacks): BoardFiltersView`
  - `syncBoardFilters(view, state, projects, ui): void`
  - `disposeBoardFilters(view): void`

- [ ] **Step 1: Create `src/ui/boardFilters.ts`**

Keep every token free of `surfaceRenderer`, `.get(`, `.set(`, `.delete(`, `saveBoard`, `focus(`, and `scrollIntoView`.

```ts
import {
  type ButtonHandle,
  type CheckboxHandle,
  mountButton,
  mountSearchField,
  mountSelect,
  mountSwitch,
  type SearchFieldHandle,
  type SelectHandle,
  type SelectProps,
} from '@openchamber/sdk/ui';
import type { BoardState } from '../domain/index.ts';
import type { ProjectsState } from '../host/projects.ts';

export interface BoardFiltersErrors {
  readonly search?: string;
  readonly assignee?: string;
  readonly toggle?: string;
}

export interface BoardFiltersUi {
  readonly searchDraft: string | undefined;
  readonly assigneeBusy: 'select' | 'clear' | null;
  readonly toggleBusy: boolean;
  readonly errors: BoardFiltersErrors;
}

export interface BoardFiltersCallbacks {
  onSearch(value: string): void;
  onAssignee(projectId: string): void;
  onClearAssignee(): void;
  onToggle(checked: boolean): void;
}

export interface BoardFiltersView {
  readonly section: HTMLElement;
  readonly controls: HTMLElement;
  readonly assigneeGroup: HTMLElement;
  readonly searchHandle: SearchFieldHandle;
  selectHandle: SelectHandle;
  clearHandle: ButtonHandle | null;
  readonly switchHandle: CheckboxHandle;
  readonly callbacks: BoardFiltersCallbacks;
}

function divWithClass(className: string, parent: HTMLElement): HTMLElement {
  const node = document.createElement('div');
  node.className = className;
  parent.append(node);
  return node;
}

function filterAssigneePlaceholder(
  status: ProjectsState['status'],
  optionCount: number,
  hasActiveAssignee: boolean,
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
  return hasActiveAssignee ? 'Select project' : 'All projects';
}

function buildFilterSelectProps(
  state: BoardState,
  projects: ProjectsState,
  ui: BoardFiltersUi,
  callbacks: BoardFiltersCallbacks,
): SelectProps & { readonly placeholder: string; readonly disabled: boolean } {
  const activeAssigneeId = state.filters?.assigneeProjectId;
  const list = projects.projects;
  const options = list.map((project) => ({
    id: project.id,
    label: project.name,
    hint: project.directory,
  }));
  const matched =
    activeAssigneeId === undefined
      ? undefined
      : list.find((project) => project.id === activeAssigneeId);
  return {
    label: 'Filter by assignee',
    value: matched === undefined ? null : matched.id,
    options,
    onChange: (projectId) => callbacks.onAssignee(projectId),
    placeholder: filterAssigneePlaceholder(
      projects.status,
      options.length,
      activeAssigneeId !== undefined,
    ),
    disabled: options.length === 0 || ui.assigneeBusy !== null,
  };
}

function paintFilterNotes(
  section: HTMLElement,
  state: BoardState,
  projects: ProjectsState,
  ui: BoardFiltersUi,
): void {
  const activeAssigneeId = state.filters?.assigneeProjectId;
  const matched =
    activeAssigneeId === undefined
      ? undefined
      : projects.projects.find((project) => project.id === activeAssigneeId);
  if (activeAssigneeId !== undefined && matched === undefined) {
    divWithClass('board-filters-assignee-current', section).textContent =
      `Filtered project: ${activeAssigneeId}`;
  }
  if (projects.status === 'loading' && projects.projects.length > 0) {
    divWithClass('board-filters-status', section).textContent = 'Loading projects...';
  }
  if (projects.status === 'error') {
    divWithClass('board-filters-host-error', section).textContent = projects.message;
  }
  const errorLines = [ui.errors.search, ui.errors.assignee, ui.errors.toggle].filter(
    (entry): entry is string => entry !== undefined,
  );
  if (errorLines.length > 0) {
    divWithClass('board-filters-error', section).textContent = errorLines.join('\n');
  }
}

function mountClearButton(
  assigneeGroup: HTMLElement,
  ui: BoardFiltersUi,
  callbacks: BoardFiltersCallbacks,
): ButtonHandle {
  return mountButton(assigneeGroup, {
    label: 'Clear assignee',
    loading: ui.assigneeBusy === 'clear',
    disabled: ui.assigneeBusy !== null,
    onClick: () => callbacks.onClearAssignee(),
  });
}

export function mountBoardFilters(
  root: HTMLElement,
  state: BoardState,
  projects: ProjectsState,
  ui: BoardFiltersUi,
  callbacks: BoardFiltersCallbacks,
): BoardFiltersView {
  const section = document.createElement('section');
  section.className = 'board-filters';
  root.prepend(section);

  const controls = divWithClass('board-filters-controls', section);
  const searchBox = divWithClass('board-filters-search', controls);
  const searchHandle = mountSearchField(searchBox, {
    label: 'Search',
    placeholder: 'Search',
    value: ui.searchDraft ?? state.filters?.search ?? '',
    onChange: (value) => callbacks.onSearch(value),
  });

  const assigneeGroup = divWithClass('board-filters-assignee', controls);
  const selectHandle = mountSelect(
    assigneeGroup,
    buildFilterSelectProps(state, projects, ui, callbacks),
  );
  const clearHandle =
    state.filters?.assigneeProjectId === undefined
      ? null
      : mountClearButton(assigneeGroup, ui, callbacks);

  const archivedGroup = divWithClass('board-filters-archived', controls);
  const switchHandle = mountSwitch(archivedGroup, {
    label: 'Show archived',
    checked: state.filters?.showArchived === true,
    disabled: ui.toggleBusy,
    onChange: (checked) => callbacks.onToggle(checked),
  });

  paintFilterNotes(section, state, projects, ui);
  return {
    section,
    controls,
    assigneeGroup,
    searchHandle,
    selectHandle,
    clearHandle,
    switchHandle,
    callbacks,
  };
}

export function syncBoardFilters(
  view: BoardFiltersView,
  state: BoardState,
  projects: ProjectsState,
  ui: BoardFiltersUi,
): void {
  view.searchHandle.update({
    value: ui.searchDraft ?? state.filters?.search ?? '',
  });

  const selectProps = buildFilterSelectProps(state, projects, ui, view.callbacks);
  let selectRemounted = false;
  if (selectProps.disabled && view.assigneeGroup.querySelector('.oc-sdk-popup') !== null) {
    view.selectHandle.dispose();
    view.selectHandle = mountSelect(view.assigneeGroup, selectProps);
    selectRemounted = true;
  } else {
    view.selectHandle.update({
      options: selectProps.options,
      value: selectProps.value,
      placeholder: selectProps.placeholder,
      disabled: selectProps.disabled,
    });
  }

  const hasActiveAssignee = state.filters?.assigneeProjectId !== undefined;
  if (hasActiveAssignee && view.clearHandle === null) {
    view.clearHandle = mountClearButton(view.assigneeGroup, ui, view.callbacks);
  } else if (!hasActiveAssignee && view.clearHandle !== null) {
    view.clearHandle.dispose();
    view.clearHandle = null;
  } else if (hasActiveAssignee && view.clearHandle !== null) {
    view.clearHandle.update({
      loading: ui.assigneeBusy === 'clear',
      disabled: ui.assigneeBusy !== null,
    });
    if (selectRemounted) {
      const clearButton = [...view.assigneeGroup.children].find(
        (node) => node.tagName === 'BUTTON' && node.classList.contains('oc-sdk-btn'),
      );
      if (clearButton !== undefined) {
        view.assigneeGroup.append(clearButton);
      }
    }
  }

  view.switchHandle.update({
    checked: state.filters?.showArchived === true,
    disabled: ui.toggleBusy,
  });

  for (const node of view.section.querySelectorAll(
    '.board-filters-assignee-current, .board-filters-status, .board-filters-host-error, .board-filters-error',
  )) {
    node.remove();
  }
  paintFilterNotes(view.section, state, projects, ui);
}

export function disposeBoardFilters(view: BoardFiltersView): void {
  view.searchHandle.dispose();
  view.selectHandle.dispose();
  view.clearHandle?.dispose();
  view.clearHandle = null;
  view.switchHandle.dispose();
  view.section.remove();
}
```

- [ ] **Step 2: Wire static filter bar, projections, `removeBoardBody()`, and root `paintMove` in `src/ui/surfaceRenderer.ts`**

1. Update imports from `'../domain/index.ts'`: replace `cardsInColumn` with `columnTitle`, `visibleCardsInColumn`, `visibleColumns` (`type SetBoardFiltersInput` is already imported since `4.2`, and `BOARD_COLUMNS` stays for `div.card-detail-move` select options). Import from `'./boardFilters.ts'`:
```ts
import {
  type BoardFiltersCallbacks,
  type BoardFiltersUi,
  type BoardFiltersView,
  disposeBoardFilters,
  mountBoardFilters,
  syncBoardFilters,
} from './boardFilters.ts';
```
2. Add module-private constant (temporary until `6.2` builds UI from live fields):
```ts
const IDLE_FILTERS_UI: BoardFiltersUi = {
  searchDraft: undefined,
  assigneeBusy: null,
  toggleBusy: false,
  errors: {},
};
```
3. On `SurfaceRenderer`, add `private filterView: BoardFiltersView | null = null;` and replace `removeRendered()` with `removeBoardBody()`:
```ts
  clear(): void {
    if (this.filterView !== null) {
      disposeBoardFilters(this.filterView);
      this.filterView = null;
    }
    this.removeBoardBody();
    this.form = null;
    this.detail = null;
    this.move = null;
    this.dragCardId = null;
  }

  private removeBoardBody(): void {
    this.assigneeView?.selectHandle.dispose();
    this.assigneeView = null;
    for (const handle of this.handles) {
      handle.dispose();
    }
    this.handles = [];
    for (const node of this.root.querySelectorAll(
      '.board-switcher, .board-columns, .card-detail, .card-move, .board-error',
    )) {
      node.remove();
    }
  }
```
4. Add `private filterCallbacks(): BoardFiltersCallbacks` returning temporary stubs (`onSearch: () => undefined`, `onAssignee: () => undefined`, `onClearAssignee: () => undefined`, `onToggle: () => undefined` — replaced in `6.2`).
5. Update `paint()`, `paintSwitcher()`, `paintColumn()`, and `paintMove()`:
```ts
  private paint(): void {
    const state = this.state;
    if (state === undefined) {
      return;
    }
    const columns = visibleColumns(state);
    if (
      this.form !== null &&
      !this.form.busy &&
      !columns.some((column) => column.id === this.form?.columnId)
    ) {
      this.form = null;
    }
    const detail = this.detail;
    if (detail !== null && !state.tasks.some((task) => task.id === detail.cardId)) {
      this.detail = null;
    }
    const move = this.move;
    if (move !== null && !move.busy) {
      const moving = state.tasks.find((task) => task.id === move.cardId);
      if (moving === undefined || moving.columnId === move.columnId) {
        this.move = null;
      }
    }
    // A repaint keeps the horizontal position, so a move on a narrow view does not jump back.
    const scrollLeft = this.root.querySelector<HTMLElement>('.board-columns')?.scrollLeft ?? 0;
    this.removeBoardBody();
    if (this.filterView === null) {
      this.filterView = mountBoardFilters(
        this.root,
        state,
        this.projects,
        IDLE_FILTERS_UI,
        this.filterCallbacks(),
      );
    } else {
      syncBoardFilters(this.filterView, state, this.projects, IDLE_FILTERS_UI);
    }
    const switcher = document.createElement('nav');
    switcher.className = 'board-switcher';
    switcher.setAttribute('aria-label', SWITCHER_LABEL);
    this.root.append(switcher);
    const row = document.createElement('div');
    row.className = 'board-columns';
    row.setAttribute('role', 'region');
    row.setAttribute('aria-label', BOARD_LABEL);
    this.root.append(row);
    for (const column of columns) {
      this.paintColumn(row, state, column.id, column.title);
    }
    if (this.move !== null && !columns.some((column) => column.id === this.move?.columnId)) {
      this.paintMove(this.root, state, this.move, columnTitle(this.move.columnId));
    }
    this.paintSwitcher(switcher, row, state);
    row.scrollLeft = scrollLeft;
    row.addEventListener('scroll', () => this.syncSwitcher(switcher, row));
    this.syncSwitcher(switcher, row);
    this.paintDetail(state);
  }
```
In `paintSwitcher`: iterate `visibleColumns(state)` and count `visibleCardsInColumn(state, column.id).length`.
In `paintColumn`: change `cardsInColumn(state, id)` -> `visibleCardsInColumn(state, id)` (preserving the rest of `paintColumn`).
In `paintMove`: rename parameter `columnTitle` -> `title` AND replace BOTH `${columnTitle}` interpolations in the `card-move-text` template with `${title}` (avoiding shadowing domain `columnTitle`!).

- [ ] **Step 3: Verify green + full test suite + typecheck + lint**

1. `bun test tests/boardFiltersSource.test.ts tests/boardFiltersPanel.test.ts tests/boardFiltersStyles.test.ts tests/surface.test.ts tests/createCard.test.ts tests/commentPanel.test.ts tests/assigneePanel.test.ts tests/movePrompt.test.ts tests/boardPolish.test.ts tests/boardAccess.test.ts` (0 failures)
2. `bun test` (0 failures)
3. `bun run typecheck` (exit 0)
4. `bun run lint` (exit 0)
5. Tick `6.1b` in `tasks.md`.

### Task 6.2: Interactive filter commands and async lifecycle (red -> green)

**Files:**
- Modify: `tests/boardFiltersPanel.test.ts`
- Modify: `src/ui/surfaceRenderer.ts`

- [ ] **Step 1: Extend `tests/boardFiltersPanel.test.ts` (part 2 — red)**

Add to `tests/boardFiltersPanel.test.ts` imports:
- `spyOn` from `'bun:test'`
- `type BoardState`, `type TaskCard` from `'../src/domain/index.ts'`
- `deserializeBoardState` from `'../src/store/index.ts'`
- `type BoardHandlers` from `'../src/ui/surfaceRenderer.ts'`
- `settle` from `'./support/dom.ts'`
- `counterDeps`, `deferred`, `fakeHost` from `'./support/host.ts'`
- `keydown`, `mountBoard`, `panelField`, `pickFilterAssignee`, `searchClearButton`, `setField`, `setSearch` from `'./support/panel.ts'`

Cover:
- Typing in `Search` keeps exact `<input>` reference, `document.activeElement`, and `selectionStart`/`selectionEnd` across sync and repaint.
- Out-of-order settle (controllable `onSetBoardFilters` promises): type `'a'` (`seq=1`), then `'ab'` (`seq=2`); reject `'ab'` with `'err'`, then resolve `'a'` -> Search `<input>` value stays `'ab'`, `div.board-filters-error` stays `'err'`, columns show `'a'` matches; and in a second run resolve `'a'` then resolve `'ab'` -> clears draft and shows `'ab'` matches.
- In-flight / errored Search `<input>` value survives unrelated `renderBoard` / `onCreateCard` paints while columns reflect the saved board, and resets on `clear()` / `renderError()`.
- Clearing `Search` via `keydown(searchInput(root), 'Escape')` (including whitespace-only `'   '`), `.oc-sdk-search-clear`, and typing `''` (`setSearch(root, '')` calls `onSetBoardFilters({ search: '' })`); pressing `Escape` inside an **empty** `Search` input (`''`) keeps an open move prompt, create form, and view-mode detail panel intact (while `keydown(root, 'Escape')` still closes them); picking a project in `Filter by assignee` and resetting via `Clear assignee`; toggling `Show archived` between 7 and 8 columns and switcher buttons; non-destructive resets restore prior cards without altering `state.tasks`.
- Real-command test via `mountBoard(fakeHost(store, [{ id: '  ', name: 'Blank', directory: '/b' }]), deps)` picking `'  '` -> rejects with `'Project id is required'` in `div.board-filters-error`, keeps assignee filter unset, `fake.setCalls === 0`.
- No auto-clear on create or move: active `assigneeProjectId: 'p1'` or `search: 'alpha'` persists across creating an excluded card (`storage.set` payload holds new card and unchanged filter while columns omit the card and form closes) or moving `'alpha'` to `'archived'` (`section.card-detail` stays open).
- Busy create form on `'archived'` while interactive `Show archived` turns off: `+` on other columns remains ignored while busy, and rejection drops the form cleanly without showing an error.
- Filter command resolve/reject preserves open `section.card-move`, edit-mode `section.card-detail` with draft, and create form; interactive `Show archived` toggle migrates an open `'archived'` `section.card-move` between `#root` and `section.board-column[data-column-id="archived"]` without duplicate prompts.
- Per-owner error isolation (`search`, `assignee`, `toggle` errors joined with `'\n'`; resolving one leaves others intact) and stale generation guard on `clear()` / `renderError()` (stale reject ignored; stale resolve repaints board over error screen).

- [ ] **Step 2: Run tests (expect red)**

Run: `bun test tests/boardFiltersPanel.test.ts` (observe interactive failures).

- [ ] **Step 3: Implement async filter state, `handleEscape` guard, and callbacks in `src/ui/surfaceRenderer.ts`**

Remove `IDLE_FILTERS_UI`, add the six async state fields on `SurfaceRenderer`, update `handleEscape` so `Escape` inside `section.board-filters` (including empty `Search`) never dismisses open prompts, forms, or detail panels, and update `clear()` as shown (monotonic `filterGeneration` is never reset; `searchSeq` resets to `0` alongside `searchDraft`/`assigneeBusy`/`toggleBusy`/`filterErrors`, while stale responses are rejected by `generation !== this.filterGeneration`):
```ts
  private handleEscape(event: KeyboardEvent): void {
    if (event.key !== ESCAPE_KEY || event.defaultPrevented) {
      return;
    }
    if (event.target instanceof Node && this.filterView?.section.contains(event.target) === true) {
      return;
    }
    ...
```
```ts
  private filterGeneration = 0;
  private searchSeq = 0;
  private searchDraft: string | undefined = undefined;
  private assigneeBusy: 'select' | 'clear' | null = null;
  private toggleBusy = false;
  private filterErrors: BoardFiltersErrors = {};
```
In `clear()`:
```ts
  clear(): void {
    this.filterGeneration += 1;
    this.searchSeq = 0;
    this.searchDraft = undefined;
    this.assigneeBusy = null;
    this.toggleBusy = false;
    this.filterErrors = {};
    if (this.filterView !== null) {
      disposeBoardFilters(this.filterView);
      this.filterView = null;
    }
    this.removeBoardBody();
    this.form = null;
    this.detail = null;
    this.move = null;
    this.dragCardId = null;
  }
```
Import `type BoardFiltersErrors` from `'./boardFilters.ts'`, and add `currentFilterUi()`, `syncFiltersInPlace()`, `setFilterError()`, `submitSearchFilter(value)`, `submitAssigneeFilter(projectId)`, `submitClearAssigneeFilter()`, `submitToggleFilter(checked)`, and `runFilterFlagCommand(...)`:

```ts
  private currentFilterUi(): BoardFiltersUi {
    return {
      searchDraft: this.searchDraft,
      assigneeBusy: this.assigneeBusy,
      toggleBusy: this.toggleBusy,
      errors: this.filterErrors,
    };
  }

  private syncFiltersInPlace(): void {
    if (this.state === undefined || this.filterView === null) {
      return;
    }
    syncBoardFilters(this.filterView, this.state, this.projects, this.currentFilterUi());
  }

  private setFilterError(owner: keyof BoardFiltersErrors, message: string | undefined): void {
    const prev = this.filterErrors;
    if (owner === 'search') {
      const { search: _dropped, ...rest } = prev;
      this.filterErrors = message === undefined ? rest : { ...rest, search: message };
      return;
    }
    if (owner === 'assignee') {
      const { assignee: _dropped, ...rest } = prev;
      this.filterErrors = message === undefined ? rest : { ...rest, assignee: message };
      return;
    }
    const { toggle: _dropped, ...rest } = prev;
    this.filterErrors = message === undefined ? rest : { ...rest, toggle: message };
  }

  private submitSearchFilter(value: string): void {
    const handlers = this.handlers;
    if (handlers === undefined) {
      return;
    }
    const generation = this.filterGeneration;
    this.searchSeq += 1;
    const seq = this.searchSeq;
    this.searchDraft = value;
    this.setFilterError('search', undefined);
    this.syncFiltersInPlace();
    handlers.onSetBoardFilters({ search: value }).then(
      (next) => {
        if (generation === this.filterGeneration && seq === this.searchSeq) {
          this.searchDraft = undefined;
          this.setFilterError('search', undefined);
        }
        this.renderBoard(next, handlers);
      },
      (reason: unknown) => {
        if (generation !== this.filterGeneration || seq !== this.searchSeq) {
          return;
        }
        this.setFilterError('search', messageOf(reason));
        this.syncFiltersInPlace();
      },
    );
  }

  private submitAssigneeFilter(projectId: string): void {
    this.runFilterFlagCommand(
      { owner: 'assignee', busy: 'select' },
      { assigneeProjectId: projectId },
    );
  }

  private submitClearAssigneeFilter(): void {
    this.runFilterFlagCommand({ owner: 'assignee', busy: 'clear' }, { assigneeProjectId: null });
  }

  private submitToggleFilter(checked: boolean): void {
    this.runFilterFlagCommand({ owner: 'toggle' }, { showArchived: checked });
  }

  private runFilterFlagCommand(
    kind: { readonly owner: 'assignee'; readonly busy: 'select' | 'clear' } | { readonly owner: 'toggle' },
    input: SetBoardFiltersInput,
  ): void {
    const handlers = this.handlers;
    if (handlers === undefined) {
      return;
    }
    if (kind.owner === 'assignee' && this.assigneeBusy !== null) {
      return;
    }
    if (kind.owner === 'toggle' && this.toggleBusy) {
      return;
    }
    const generation = this.filterGeneration;
    if (kind.owner === 'assignee') {
      this.assigneeBusy = kind.busy;
    } else {
      this.toggleBusy = true;
    }
    this.setFilterError(kind.owner, undefined);
    this.syncFiltersInPlace();
    handlers.onSetBoardFilters(input).then(
      (next) => {
        if (generation === this.filterGeneration) {
          if (kind.owner === 'assignee') {
            this.assigneeBusy = null;
          } else {
            this.toggleBusy = false;
          }
          this.setFilterError(kind.owner, undefined);
        }
        this.renderBoard(next, handlers);
      },
      (reason: unknown) => {
        if (generation !== this.filterGeneration) {
          return;
        }
        if (kind.owner === 'assignee') {
          this.assigneeBusy = null;
        } else {
          this.toggleBusy = false;
        }
        this.setFilterError(kind.owner, messageOf(reason));
        this.syncFiltersInPlace();
      },
    );
  }
```
Update `filterCallbacks()` to call `this.submitSearchFilter(value)`, `this.submitAssigneeFilter(projectId)`, `this.submitClearAssigneeFilter()`, and `this.submitToggleFilter(checked)`. Pass `this.currentFilterUi()` to `mountBoardFilters` and `syncBoardFilters` inside `paint()`.

- [ ] **Step 4: Verify green + full test suite + typecheck + lint**

1. `bun test tests/boardFiltersPanel.test.ts` (0 failures)
2. `bun test` (0 failures)
3. `bun run typecheck` (exit 0)
4. `bun run lint` (exit 0)
5. Tick `6.2` in `tasks.md`.

### Task 6.3: In-place `setProjects` sync, disposal, parity, focus/scroll, and multi-surface tests (red -> green)

**Files:**
- Modify: `tests/boardFiltersPanel.test.ts`
- Modify: `src/ui/surfaceRenderer.ts`

- [ ] **Step 1: Extend `tests/boardFiltersPanel.test.ts` (part 3 — red)**

Add `'createBoardReady'` from `'../src/ui/boardReady.ts'`, `'BOARD_STORAGE_KEY'` / `'serializeBoardState'` from `'../src/store/index.ts'`, and `type JsonValue` from `'@openchamber/sdk'` to `tests/boardFiltersPanel.test.ts`. Cover:
- `setProjects` updates `section.board-filters` in place BEFORE `this.detail === null` check (no card detail open), and mounts nothing before first `renderBoard` or after `clear()` / `renderError()`.
- Equal `ProjectsState` emits 0 `MutationObserver` mutations (`new window.MutationObserver(...)` since `installDom()` does not assign global `MutationObserver`; `observer.takeRecords().length === 0`, with `detail === null`) + positive control (`> 0` on changed projects).
- Open `Filter by assignee` popup stays open with updated option labels (`filterAssigneeOptionLabels(root)`) on `setProjects({ status: 'ready', projects: [P1, P2] })`.
- Closing open `Filter by assignee` popup on disable (`ready []`): setup `setProjects({ status: 'ready', projects: [P1] })`, then `renderBoard(boardWithFilters({ assigneeProjectId: 'p1' }), handlers)`, `openFilterAssignee(root)`, then `setProjects({ status: 'ready', projects: [] })`; assert `section.board-filters .oc-sdk-popup` is `null` and `[...div.board-filters-assignee.children].map((n) => n.className)` ends with the `.oc-sdk-select` element followed by the `Clear assignee` button.
- Normalized `outerHTML` parity (`replace(/oc-sdk-select-\d+/g, 'oc-sdk-select-N')`) between full `paint()` and never-opened-popup `syncBoardFilters` with zero duplicate note nodes across status/assignee/error transitions.
- Single disposal: spy `removeEventListener('focusout', ...)` on filter `.oc-sdk-select` scoped as `filterSection(root)?.querySelector('.oc-sdk-select') ?? null`: `renderBoard` -> `{ focusoutRemovals: 0, connected: true }` (same element kept); `clear()`, `renderError()`, and popup-disable remount -> `{ focusoutRemovals: 1, connected: false }` for the watched instance; balanced `window` `addEventListener`/`removeEventListener` counts for `'resize'` and `'scroll'`; `Clear assignee` button (`'click'`), Search `input.oc-sdk-input` (`'input'` & `'keydown'`), `.oc-sdk-search-clear` (`'click'`), and `[role="switch"]` (`'click'`) each wrapped with `removeEventListener` spy are removed exactly once and have `isConnected === false` on `clear()`.
- `focus()` and `scrollIntoView()` spy checks: `0` `focus()` and `0` `scrollIntoView()` during mount, typing, `sync`, `Clear assignee`, `Show archived`, and `setProjects` (with popup closed); for `Escape` and `.oc-sdk-search-clear`, clear spies after setup's `input.focus()`, snapshot `focusSpy.mock.calls.length` immediately AFTER `keydown`/`click` dispatch returns (SDK `clearValue` calls `input.focus()` after `onChange`), and assert count does not grow on busy paint or resolve while `scrollIntoView` stays `0`; for `pickFilterAssignee`, clear spies before `pickFilterAssignee`, snapshot both `focusSpy.mock.calls.length` and `scrollSpy.mock.calls.length` inside `onSetBoardFilters` (SDK `pick` calls `trigger.focus()` before `onChange`, and `openFilterAssignee` inside `pickFilterAssignee` calls `scrollIntoView`), and assert neither grows on busy paint or resolve; for popup-disable (`ready []`), call `focusSpy.mockClear()` and `scrollSpy.mockClear()` AFTER `openFilterAssignee(root)` and BEFORE `setProjects({ status: 'ready', projects: [] })`, then assert both counts are `0`.
- Both `panel` and `page` mount identical `section.board-filters` structures on a shared store (compare `filterSection(panelRoot)?.outerHTML` and `filterSection(pageRoot)?.outerHTML` after `.replace(/oc-sdk-select-\d+/g, 'oc-sdk-select-N')`), a second `createBoardReady` load keeps the same `searchInput(root)` `<input>` reference and single `section.board-filters`, and reloading `page` reflects `Search` and `Show archived` saved by `panel`.

- [ ] **Step 2: Run tests (expect red)**

Run: `bun test tests/boardFiltersPanel.test.ts` (expect `setProjects` filter sync failures).

- [ ] **Step 3: Wire `this.syncFiltersInPlace()` into `setProjects` in `src/ui/surfaceRenderer.ts`**

Insert `this.syncFiltersInPlace();` inside `SurfaceRenderer.setProjects(next)` immediately AFTER `this.refreshCardMeta();` and BEFORE `const view = this.assigneeView;`:
```ts
    this.projects =
      next.status === 'error'
        ? { status: 'error', projects, message: next.message }
        : { status: next.status, projects };
    this.refreshCardMeta();
    this.syncFiltersInPlace();
    const view = this.assigneeView;
    const detail = this.detail;
    const state = this.state;
    if (state === undefined || detail === null || detail.mode !== 'view' || view === null) {
      return;
    }
```

- [ ] **Step 4: Verify green + full test suite + typecheck + lint**

1. `bun test tests/boardFiltersPanel.test.ts` (0 failures)
2. `bun test` (0 failures)
3. `bun run typecheck` (exit 0)
4. `bun run lint` (exit 0)
5. Tick `6.3` in `tasks.md`.

---

## Group 7: Full Run, Build, Verification, and Commit

### Task 7.1: Full test suite verification

- [ ] **Step 1:** Run `bun test` and confirm every test file passes with 0 failures. Tick `7.1` in `tasks.md`.

### Task 7.2: Format, build, and full check gate

- [ ] **Step 1:** Run `bun run format` (formats modified files cleanly; no config edits or ignore comments).
- [ ] **Step 2:** Run `bun run build` (rebuilding `panel/main.js` and `panel/page.js`).
- [ ] **Step 3:** Run `bun run check` (`format:check`, `lint`, `typecheck`, `test`, `build`, `verify:manifest`) and confirm exit 0. Tick `7.2` in `tasks.md`.

### Task 7.3: Write `apply.md`, `verify.md`, and validate change

**Files:**
- Create: `openspec/changes/kanban-07-board-filters/apply.md`
- Create: `openspec/changes/kanban-07-board-filters/verify.md`

- [ ] **Step 1:** Write `openspec/changes/kanban-07-board-filters/apply.md` matching `openspec/schemas/superspec/templates/apply.md` and `kanban-06` style:
  - `Iteration`, `Applied at`, `Executor`, `Worktree: none (branch kanban-07-board-filters, no git worktree)`, `Branch: kanban-07-board-filters`, `Commits Range: none (implementation commit follows)`, `Tasks`, `Next step`;
  - red->green summary, explicit manifest note (`capabilities stays ['sessions']`), deviations note (`queue.md` entry 1 default view superseded by queue line 9/entry 7; `queue.md` entry 9 narrowed so `setBoardFilters` is not logged; zero deviation from entry 7 itself), open recommendation on search debounce / queue depth (not installed under `no-unapproved-limits.mdc`), and downstream obligations for slices `8, 11, 17, 18, 25` [`board.tasks` / `cardsInColumn`, never `visibleCardsInColumn` / `matchesBoardFilters`], `9`, `11`, `15`, `16`, `17/18/20` [do not put board settings in `BoardFilters`; add new top-level keys explicitly to `deserializeBoardState` and `serializeBoardState`], `19`, and `22`.
- [ ] **Step 2:** Run `openspec validate kanban-07-board-filters --json` and `openspec validate --all --json` as two separate Shell calls and record both exit results in `verify.md`.
- [ ] **Step 3:** Write `openspec/changes/kanban-07-board-filters/verify.md` with sections 1–5, `Overall Decision`, pre-merge delta sync note, design coherence spot-check, `Push: N/A — push forbidden`, full requirement/scenario coverage matrix across all 8 specs, and the exact post-archive `## Purpose` texts for Phase D on `master`:
  - `openspec/specs/board-filters/spec.md`: `'A person narrows the visible board by text search, assignee project, and a show-archived switch; filters are stored in kanban-flow.board and never delete cards.'`
  - `openspec/specs/board-columns/spec.md`: `'The panel and the page show one board: seven default statuses (eight with the archive filter on), heading counts of visible cards, cards per column, and a load of kanban-flow.board that never writes storage.'`
  Tick `7.3` in `tasks.md`.

### Task 7.4: Final staging and commit on `kanban-07-board-filters`

- [ ] **Step 1:** Tick `7.4` in `tasks.md`.
- [ ] **Step 2:** Run `git ls-files openspec/changes/kanban-07-board-filters/.openspec.yaml` (must print empty — dotfile never staged).
- [ ] **Step 3:** Run `git status --short` (expect only untracked `.agents/skills/*`, `.cursor/rules/simple-cli-commands.mdc`, and `.openspec.yaml` besides our explicit changed/added files and `openspec/changes/kanban-07-board-filters`; `git status --short -- src tests panel` must show only the files listed below).
- [ ] **Step 4:** Stage explicit file paths `git add -- src/domain/board.ts src/domain/index.ts src/store/boardRepository.ts src/ui/boardFilters.ts src/ui/boardReady.ts src/ui/surfaceRenderer.ts panel/style.css panel/main.js panel/page.js tests/support/dom.ts tests/support/host.ts tests/support/panel.ts tests/assigneePanelSync.test.ts tests/assigneePanel.test.ts tests/boardAccess.test.ts tests/boardPolish.test.ts tests/commentPanel.test.ts tests/createCard.test.ts tests/movePrompt.test.ts tests/surface.test.ts tests/boardFiltersDomain.test.ts tests/boardFiltersStore.test.ts tests/boardFiltersCommand.test.ts tests/boardFiltersStyles.test.ts tests/boardFiltersSource.test.ts tests/boardFiltersPanel.test.ts` (separate call), then `git add -- openspec/changes/kanban-07-board-filters ':(exclude)openspec/changes/kanban-07-board-filters/.openspec.yaml'` (separate call), run `git diff --cached --name-only` to verify zero path segments starting with `.` and zero unintended files, and commit `feat(kanban-07): add board filters and hide archived column by default`.
