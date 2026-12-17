# Board Persistence (Event Log & Card Timeline) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a pure domain event-log engine (`applyBoardCommand`, `eventsForCard`), two-key `kanban-flow.events` + `kanban-flow.board` persistence with strict schema validation, 64 KiB guards, and compare-before-restore rollback, two-key readiness and queued command wiring through the single `saveBoard(` call site, a shared `formatDisplayTime` helper, and a read-only reverse-chronological `section.card-events` timeline on both `panel` and `page` surfaces.

**Architecture:** `src/domain/events.ts` defines the 9-variant `BoardEvent` / 8-variant `CardEvent` union, `CARD_UPDATED_FIELDS`, `applyBoardCommand`, and `eventsForCard` without touching `src/domain/board.ts` or referencing clocks/DOM/SDK. `src/store/boardRepository.ts` exports `EVENT_LOG_STORAGE_KEY`, `SaveBoardEventsOptions`, `deserializeEventLog`, `serializeEventLog`, `loadEvents`, and extends `saveBoard` with events-first write and compare-before-restore rollback (`storage.delete` allowed ONLY here). `src/ui/boardReady.ts` hydrates both keys in `ready`, routes all 10 commands via `applyBoardCommand` through `applyAndSave` (keeping one `saveBoard(` call site), passes `deps.nowIso()` on `onSetUserLabel`, and updates `SurfaceRenderer.setEvents` without DOM mutation until `renderBoard`; `src/ui/formatTime.ts` and `src/ui/cardEvents.ts` render the plain-text timeline last inside view-mode `section.card-detail` while `panel/style.css` adds `--oc-*` / `rem` / `thin` styles.

**Tech Stack:** TypeScript strict (`exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, `noUnusedLocals`, `noUnusedParameters`, `verbatimModuleSyntax`), Bun, `bun:test` with happy-dom, `@openchamber/sdk` (`v2.8.2`) and `@openchamber/sdk/ui`, Biome recommended (`--error-on-warnings`).

## Global Constraints

- Exact storage keys: `BOARD_STORAGE_KEY = 'kanban-flow.board'` and `EVENT_LOG_STORAGE_KEY = 'kanban-flow.events'`.
- Exact error messages:
  - Empty/blank `nowIso` passed to logged domain commands: `Timestamp is required` (runs AFTER domain validation, except `createCard` validates `Card title is required` -> `Unknown column` -> `Card id already exists` -> `Card id is required` -> `Timestamp is required`, and even no-op `setCardAssignee` / `clearCardAssignee` reject with `Timestamp is required` on empty/blank `nowIso`).
  - Store event log syntax/schema errors:
    - Top-level non-object / non-array `raw.events` / invalid `serializeEventLog` / invalid `appendedEvents` input: `Invalid event log in storage`
    - Non-object item inside `events`: `Invalid event record: expected object`
    - Invalid per-record `kind`, missing/blank required string, invalid `ColumnId`, `fromColumnId === toColumnId`, invalid `'cascade' in raw` (on `card.moved` only), invalid `'previousProjectId' in raw` / `=== projectId`, missing/blank `previousProjectId` on `card.unassigned`, `parentId === cardId`, `'cardId' in raw` on `board.user_label_set`, empty/out-of-order/duplicated `'changedFields' in raw` on `card.updated`: `Invalid event record: malformed fields`
    - Invalid `eventsOptions.eventsKey` (`''`, `'   '`, `storageKey`, non-string): `Invalid event log storage key` (checked at Step 0 before checking `.length`)
  - Size guards (`GUEST_STORAGE_VALUE_BYTES = 65536`):
    - Board payload overflow: ``Board is too large for host storage: ${String(boardBytes)} bytes, limit ${String(GUEST_STORAGE_VALUE_BYTES)}``
    - Combined event log overflow: ``Event log is too large for host storage: ${String(eventsBytes)} bytes, limit ${String(GUEST_STORAGE_VALUE_BYTES)}``
  - Rollback failure composite error: ``Board write failed: ${messageOf(boardError)}; event log rollback failed: ${messageOf(rollbackError)}`` (where `messageOf` stays module-private and converts `Error` -> `error.message` and non-`Error` -> `String(reason)`).
  - Unreachable host check retained inside `applyAndSave` in `src/ui/boardReady.ts`: `Host is not ready`.
- Purity & invariant rules (scan full source text including comments — NEVER put forbidden words in comments):
  - `src/domain/events.ts`: zero `/\b(document|window|Date|crypto|randomUUID|toISOString)\b/` and zero `@openchamber/sdk`.
  - `src/ui/boardReady.ts`: **exactly one** `saveBoard(` occurrence, zero `randomUUID`, zero `toISOString`, imports `subscribeHostProjects` directly from `../host/projects.ts` (never `../host/index.ts`), and passes `deps.nowIso()` on `onSetUserLabel`.
  - `src/ui/cardEvents.ts` and `src/ui/formatTime.ts`: zero import of `surfaceRenderer.ts` (`./surfaceRenderer`) and zero matches for `/blocked|done|archived/`, `.get(`, `.set(`, `.delete(`, `saveBoard`, `focus(`, `scrollIntoView`, `startSession`, `openSession`, `listProjects`, `listWorktrees`, or `listSessions`.
  - `src/ui/surfaceRenderer.ts`: preserves `source.split('focus(').length - 1 === 2` (`focusFirstField` and `focusCard` only) and matches zero of `/blocked|done|archived/`, `.get(`, `.set(`, `.delete(`, `saveBoard`, or `scrollIntoView`.
  - `src/store/boardRepository.ts` is the ONLY file in `src/` permitted to call `storage.delete(...)` (strictly inside `saveBoard` rollback).
- CSS rules (`panel/style.css`): added `.card-event*` rules MUST have zero `--[\w-]+\s*:` declarations, zero `px` tokens, and **zero `/* ... */` comments directly before any added selector group** (`declarationsOf` in `tests/support/panel.ts` does not strip comments before comma-separated selectors); `#root { padding: 12px; }` stays intact.
- Limits & fallbacks policy: zero implicit `[]` fallbacks on corrupt `EVENT_LOG_STORAGE_KEY`; zero unapproved storage-size warnings or compaction/display caps (`no-unapproved-limits.mdc`, `no-implicit-defaults-fallbacks.mdc`).
- Shell & workflow rules: PowerShell, ONE command per Shell call (`&&` / `;` / pipelines forbidden); `openspec/goals/**` and `openspec/specs/**` untouched during Phase C; no intermediate commits before Task 7.4; `package.json` stays untouched (`openchamber.contributes.capabilities` stays `['sessions']`).

---

## Group 0: Pre-flight

### Task 0.1: Verify branch, spec commit, git hygiene, and baseline tests

- [ ] **Step 1:** Run `git branch --show-current` (expect `kanban-09-board-persistence`).
- [ ] **Step 2:** Run `git log -1 -- openspec/changes/kanban-09-board-persistence` (expect non-empty spec commit; stop if empty).
- [ ] **Step 3:** Run `git status --short` (expect ONLY `.agents/skills/*`, `.cursor/rules/simple-cli-commands.mdc`, `openspec/goals/hermes-kanban-board/queue.md`, `openspec/changes/archive/2026-12-04-kanban-07-board-filters/.openspec.yaml`, `openspec/changes/archive/2026-12-04-kanban-08-card-dependencies/.openspec.yaml`, `openspec/changes/kanban-09-board-persistence/.openspec.yaml`; stop on any other dirty path).
- [ ] **Step 4:** Run `bun test` (expect 0 failures). Tick `0.1` in `tasks.md`.

---

## Group 1: Pure Domain Event Engine

### Task 1.1a: Create `tests/boardPersistenceDomain.test.ts` Part 1 (red)

**Files:**
- Create: `tests/boardPersistenceDomain.test.ts`

**Interfaces:**
- Consumes from `src/domain/index.ts`: `addComment`, `BOARD_COLUMNS`, `type BoardFilters`, `type BoardState`, `clearCardAssignee`, `type ColumnId`, `createCard`, `linkCardParent`, `moveCard`, `setBoardFilters`, `setCardAssignee`, `setUserLabel`, `type TaskCard`, `unlinkCardParent`, `updateCard`, plus new exports `type CardUpdatedField`, `CARD_UPDATED_FIELDS`, `type BoardEvent`, `type CardEvent`, `type SetUserLabelCommandInput`, `type BoardCommand`, `type BoardCommandResult`, `applyBoardCommand`, `eventsForCard`.

- [ ] **Step 1: Write `tests/boardPersistenceDomain.test.ts` (Part 1)**

```ts
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import * as domainBarrel from '../src/domain/index.ts';
import {
  type AddCommentInput,
  addComment,
  applyBoardCommand,
  BOARD_COLUMNS,
  type BoardCommand,
  type BoardCommandResult,
  type BoardEvent,
  type BoardFilters,
  type BoardState,
  CARD_UPDATED_FIELDS,
  type CardEvent,
  type CardUpdatedField,
  type ClearCardAssigneeInput,
  type ColumnId,
  type CreateCardInput,
  clearCardAssignee,
  createCard,
  type LinkCardParentInput,
  linkCardParent,
  type MoveCardInput,
  moveCard,
  type SetBoardFiltersInput,
  type SetCardAssigneeInput,
  type SetUserLabelCommandInput,
  setBoardFilters,
  setCardAssignee,
  setUserLabel,
  type TaskCard,
  type UnlinkCardParentInput,
  type UpdateCardInput,
  unlinkCardParent,
  updateCard,
  eventsForCard,
} from '../src/domain/index.ts';

const NOW_ISO = '2026-12-04T08:00:00.000Z';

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

describe('domain events barrel, existing signatures, and purity', () => {
  test('exports new event types/functions and keeps existing src/domain/board.ts signatures intact', () => {
    const _field: CardUpdatedField = 'title';
    const _cmd: BoardCommand = {
      type: 'createCard',
      input: { id: 'x', title: 'X', columnId: 'todo', nowIso: NOW_ISO },
    };
    const _labelCmd: SetUserLabelCommandInput = { label: 'Ann', nowIso: NOW_ISO };
    expect(_field).toBe('title');
    expect(_cmd.type).toBe('createCard');
    expect(_labelCmd.label).toBe('Ann');

    expect(CARD_UPDATED_FIELDS).toEqual(['title', 'description', 'priority']);
    expect(typeof domainBarrel.applyBoardCommand).toBe('function');
    expect(typeof domainBarrel.eventsForCard).toBe('function');

    const _create = createCard satisfies (b: BoardState, i: CreateCardInput) => BoardState;
    const _update = updateCard satisfies (b: BoardState, i: UpdateCardInput) => BoardState;
    const _move = moveCard satisfies (b: BoardState, i: MoveCardInput) => BoardState;
    const _comment = addComment satisfies (b: BoardState, i: AddCommentInput) => BoardState;
    const _setLabel = setUserLabel satisfies (b: BoardState, i: { readonly label: string }) => BoardState;
    const _assign = setCardAssignee satisfies (b: BoardState, i: SetCardAssigneeInput) => BoardState;
    const _clearAssign = clearCardAssignee satisfies (
      b: BoardState,
      i: ClearCardAssigneeInput,
    ) => BoardState;
    const _link = linkCardParent satisfies (b: BoardState, i: LinkCardParentInput) => BoardState;
    const _unlink = unlinkCardParent satisfies (b: BoardState, i: UnlinkCardParentInput) => BoardState;
    const _filters = setBoardFilters satisfies (b: BoardState, i: SetBoardFiltersInput) => BoardState;
    expect([_create, _update, _move, _comment, _setLabel, _assign, _clearAssign, _link, _unlink, _filters]).toHaveLength(10);
  });

  test('src/domain/events.ts is pure and avoids DOM, clocks, randomness, and SDK', () => {
    const src = readFileSync('src/domain/events.ts', 'utf8');
    expect(src).not.toMatch(/\b(document|window|Date|crypto|randomUUID|toISOString)\b/);
    expect(src).not.toContain('@openchamber/sdk');
  });
});

describe('applyBoardCommand emission across all 10 commands', () => {
  test('emits exact events for createCard, updateCard (incl. no-change and -0 vs 0), moveCard (incl. cascade), addComment, setUserLabel, assign/unassign, link/unlink, and setBoardFilters', () => {
    // 1. createCard (incl. non-trimmed whitespace nowIso preserved verbatim)
    const empty = boardOf({});
    const created: BoardCommandResult = applyBoardCommand(empty, {
      type: 'createCard',
      input: { id: 'c1', title: '  Alpha  ', columnId: 'todo', nowIso: ' T ' },
    });
    expect(created.board).toEqual(
      createCard(empty, { id: 'c1', title: '  Alpha  ', columnId: 'todo', nowIso: ' T ' }),
    );
    expect(created.events).toEqual([
      { kind: 'card.created', cardId: 'c1', columnId: 'todo', timestamp: ' T ' },
    ]);

    // 2. updateCard changedFields in canonical order + no-change + negative zero parity
    const upBoard = boardOf(
      {},
      makeTask('u1', 'todo', { title: 'Old', description: 'D0', priority: 1 }),
      makeTask('u2', 'todo', { title: 'NegZero', description: '', priority: -0 }),
    );
    const allChanged = applyBoardCommand(upBoard, {
      type: 'updateCard',
      input: { id: 'u1', title: 'New', description: 'D1', priorityText: '2', nowIso: NOW_ISO },
    });
    expect(allChanged.events).toEqual([
      {
        kind: 'card.updated',
        cardId: 'u1',
        changedFields: ['title', 'description', 'priority'],
        timestamp: NOW_ISO,
      },
    ]);
    const twoChanged = applyBoardCommand(upBoard, {
      type: 'updateCard',
      input: { id: 'u1', title: 'Old', description: 'D1', priorityText: '', nowIso: NOW_ISO },
    });
    expect(twoChanged.events).toEqual([
      { kind: 'card.updated', cardId: 'u1', changedFields: ['description', 'priority'], timestamp: NOW_ISO },
    ]);
    const noChange = applyBoardCommand(upBoard, {
      type: 'updateCard',
      input: { id: 'u1', title: '  Old ', description: 'D0', priorityText: '1', nowIso: NOW_ISO },
    });
    expect(noChange.events).toEqual([{ kind: 'card.updated', cardId: 'u1', timestamp: NOW_ISO }]);
    expect('changedFields' in (noChange.events[0] ?? {})).toBe(false);

    const negZeroNoChange = applyBoardCommand(upBoard, {
      type: 'updateCard',
      input: { id: 'u2', title: 'NegZero', description: '', priorityText: '0', nowIso: NOW_ISO },
    });
    expect(negZeroNoChange.events).toEqual([{ kind: 'card.updated', cardId: 'u2', timestamp: NOW_ISO }]);
    expect('changedFields' in (negZeroNoChange.events[0] ?? {})).toBe(false);

    // 3. moveCard primary + direct cascades in next.tasks order + zero cascade for grandchild, multi-parent, wrong-col child, or open->open/done<->archived
    const mvBoard = boardOf(
      {},
      makeTask('ch1', 'todo', { parentIds: ['p'] }),
      makeTask('grand', 'todo', { parentIds: ['ch1'] }),
      makeTask('p', 'todo'),
      makeTask('ch2', 'todo', { parentIds: ['p'] }),
      makeTask('ch-triage', 'triage', { parentIds: ['p'] }),
      makeTask('ch-multi', 'todo', { parentIds: ['p', 'open2'] }),
      makeTask('open2', 'running'),
      makeTask('pReady', 'ready'),
      makeTask('chReady', 'todo', { parentIds: ['pReady'] }),
    );
    const openToOpen = applyBoardCommand(mvBoard, {
      type: 'moveCard',
      input: { id: 'p', columnId: 'running', nowIso: NOW_ISO },
    });
    expect(openToOpen.events).toEqual([
      { kind: 'card.moved', cardId: 'p', fromColumnId: 'todo', toColumnId: 'running', timestamp: NOW_ISO },
    ]);

    const closedMove = applyBoardCommand(mvBoard, {
      type: 'moveCard',
      input: { id: 'p', columnId: 'done', nowIso: NOW_ISO },
    });
    expect(closedMove.events).toEqual([
      { kind: 'card.moved', cardId: 'p', fromColumnId: 'todo', toColumnId: 'done', timestamp: NOW_ISO },
      { kind: 'card.moved', cardId: 'ch1', fromColumnId: 'todo', toColumnId: 'ready', cascade: true, timestamp: NOW_ISO },
      { kind: 'card.moved', cardId: 'ch2', fromColumnId: 'todo', toColumnId: 'ready', cascade: true, timestamp: NOW_ISO },
    ]);
    expect(closedMove.events.some((event) => 'cardId' in event && event.cardId === 'grand')).toBe(false);
    expect('cascade' in (closedMove.events[0] ?? {})).toBe(false);

    const closedFromReady = applyBoardCommand(closedMove.board, {
      type: 'moveCard',
      input: { id: 'pReady', columnId: 'done', nowIso: NOW_ISO },
    });
    expect(closedFromReady.events).toEqual([
      { kind: 'card.moved', cardId: 'pReady', fromColumnId: 'ready', toColumnId: 'done', timestamp: NOW_ISO },
      { kind: 'card.moved', cardId: 'chReady', fromColumnId: 'todo', toColumnId: 'ready', cascade: true, timestamp: NOW_ISO },
    ]);

    const doneToArchived = applyBoardCommand(closedMove.board, {
      type: 'moveCard',
      input: { id: 'p', columnId: 'archived', nowIso: NOW_ISO },
    });
    expect(doneToArchived.events).toEqual([
      { kind: 'card.moved', cardId: 'p', fromColumnId: 'done', toColumnId: 'archived', timestamp: NOW_ISO },
    ]);

    const reopenedToTodo = applyBoardCommand(closedMove.board, {
      type: 'moveCard',
      input: { id: 'p', columnId: 'todo', nowIso: NOW_ISO },
    });
    expect(reopenedToTodo.events).toEqual([
      { kind: 'card.moved', cardId: 'p', fromColumnId: 'done', toColumnId: 'todo', timestamp: NOW_ISO },
      { kind: 'card.moved', cardId: 'ch1', fromColumnId: 'ready', toColumnId: 'todo', cascade: true, timestamp: NOW_ISO },
      { kind: 'card.moved', cardId: 'ch2', fromColumnId: 'ready', toColumnId: 'todo', cascade: true, timestamp: NOW_ISO },
    ]);
    expect(reopenedToTodo.events.some((event) => 'cardId' in event && event.cardId === 'grand')).toBe(false);

    const reopenedToReady = applyBoardCommand(closedFromReady.board, {
      type: 'moveCard',
      input: { id: 'pReady', columnId: 'ready', nowIso: NOW_ISO },
    });
    expect(reopenedToReady.events).toEqual([
      { kind: 'card.moved', cardId: 'pReady', fromColumnId: 'done', toColumnId: 'ready', timestamp: NOW_ISO },
      { kind: 'card.moved', cardId: 'chReady', fromColumnId: 'ready', toColumnId: 'todo', cascade: true, timestamp: NOW_ISO },
    ]);

    // 4. addComment preserves pre-stored verbatim userLabel and omits text
    const commentBoard = boardOf({ userLabel: '  Ann  ' }, makeTask('c1', 'todo'));
    const commented = applyBoardCommand(commentBoard, {
      type: 'addComment',
      input: { id: 'c1', text: 'Hi', nowIso: NOW_ISO },
    });
    expect(commented.events).toEqual([
      { kind: 'card.commented', cardId: 'c1', author: '  Ann  ', timestamp: NOW_ISO },
    ]);
    expect('text' in (commented.events[0] ?? {})).toBe(false);

    // 5. setUserLabel trims userLabel, omits cardId, and emits even on unchanged repeat
    const lbl1 = applyBoardCommand(boardOf({}), {
      type: 'setUserLabel',
      input: { label: '  Ann  ', nowIso: NOW_ISO },
    });
    expect(lbl1.events).toEqual([{ kind: 'board.user_label_set', userLabel: 'Ann', timestamp: NOW_ISO }]);
    expect('cardId' in (lbl1.events[0] ?? {})).toBe(false);
    const lbl2 = applyBoardCommand(lbl1.board, {
      type: 'setUserLabel',
      input: { label: 'Ann', nowIso: NOW_ISO },
    });
    expect(lbl2.events).toEqual([{ kind: 'board.user_label_set', userLabel: 'Ann', timestamp: NOW_ISO }]);

    // 6 & 7. setCardAssignee / clearCardAssignee emit ONLY on real change of assigneeProjectId
    const asBoard = boardOf({}, makeTask('a1', 'todo'));
    const assigned = applyBoardCommand(asBoard, {
      type: 'setCardAssignee',
      input: { id: 'a1', projectId: ' p1 ', nowIso: NOW_ISO },
    });
    expect(assigned.events).toEqual([
      { kind: 'card.assigned', cardId: 'a1', projectId: ' p1 ', timestamp: NOW_ISO },
    ]);
    expect('previousProjectId' in (assigned.events[0] ?? {})).toBe(false);

    const repeatIso = '2026-12-04T08:30:00.000Z';
    const sameAssign = applyBoardCommand(assigned.board, {
      type: 'setCardAssignee',
      input: { id: 'a1', projectId: ' p1 ', nowIso: repeatIso },
    });
    expect(sameAssign.events).toEqual([]);
    expect(sameAssign.board.tasks[0]?.updatedAtIso).toBe(repeatIso);

    const reassigned = applyBoardCommand(assigned.board, {
      type: 'setCardAssignee',
      input: { id: 'a1', projectId: 'p2', nowIso: NOW_ISO },
    });
    expect(reassigned.events).toEqual([
      { kind: 'card.assigned', cardId: 'a1', projectId: 'p2', previousProjectId: ' p1 ', timestamp: NOW_ISO },
    ]);

    const cleared = applyBoardCommand(reassigned.board, {
      type: 'clearCardAssignee',
      input: { id: 'a1', nowIso: NOW_ISO },
    });
    expect(cleared.events).toEqual([
      { kind: 'card.unassigned', cardId: 'a1', previousProjectId: 'p2', timestamp: NOW_ISO },
    ]);
    const clearedAgain = applyBoardCommand(cleared.board, {
      type: 'clearCardAssignee',
      input: { id: 'a1', nowIso: NOW_ISO },
    });
    expect(clearedAgain.events).toEqual([]);

    // 8 & 9. linkCardParent / unlinkCardParent emit card.linked/unlinked + cascade card.moved iff ready<->todo transitions
    const depBoard = boardOf(
      {},
      makeTask('pOpen', 'todo'),
      makeTask('pClosed', 'done'),
      makeTask('cReady', 'ready'),
      makeTask('cTodo', 'todo'),
    );
    const linkedCascade = applyBoardCommand(depBoard, {
      type: 'linkCardParent',
      input: { childId: 'cReady', parentId: 'pOpen', nowIso: NOW_ISO },
    });
    expect(linkedCascade.events).toEqual([
      { kind: 'card.linked', cardId: 'cReady', parentId: 'pOpen', timestamp: NOW_ISO },
      { kind: 'card.moved', cardId: 'cReady', fromColumnId: 'ready', toColumnId: 'todo', cascade: true, timestamp: NOW_ISO },
    ]);
    const linkedClosedParent = applyBoardCommand(linkedCascade.board, {
      type: 'linkCardParent',
      input: { childId: 'cTodo', parentId: 'pClosed', nowIso: NOW_ISO },
    });
    expect(linkedClosedParent.events).toEqual([
      { kind: 'card.linked', cardId: 'cTodo', parentId: 'pClosed', timestamp: NOW_ISO },
    ]);

    const unlinkedCascade = applyBoardCommand(linkedClosedParent.board, {
      type: 'unlinkCardParent',
      input: { childId: 'cReady', parentId: 'pOpen', nowIso: NOW_ISO },
    });
    expect(unlinkedCascade.events).toEqual([
      { kind: 'card.unlinked', cardId: 'cReady', parentId: 'pOpen', timestamp: NOW_ISO },
      { kind: 'card.moved', cardId: 'cReady', fromColumnId: 'todo', toColumnId: 'ready', cascade: true, timestamp: NOW_ISO },
    ]);
    const unlinkedClosedParent = applyBoardCommand(unlinkedCascade.board, {
      type: 'unlinkCardParent',
      input: { childId: 'cTodo', parentId: 'pClosed', nowIso: NOW_ISO },
    });
    expect(unlinkedClosedParent.events).toEqual([
      { kind: 'card.unlinked', cardId: 'cTodo', parentId: 'pClosed', timestamp: NOW_ISO },
    ]);

    // 10. setBoardFilters emits zero events and needs no nowIso
    const filtered = applyBoardCommand(unlinkedClosedParent.board, {
      type: 'setBoardFilters',
      input: { search: 'x' },
    });
    expect(filtered.board.filters).toEqual({ search: 'x' });
    expect(filtered.events).toEqual([]);
  });
});
```

- [ ] **Step 2: Run Part 1 tests (expect red)**

Run: `bun test tests/boardPersistenceDomain.test.ts` (expect compilation/export failure). Tick `1.1a` in `tasks.md`.

### Task 1.1b: Extend `tests/boardPersistenceDomain.test.ts` Part 2 (red)

**Files:**
- Modify: `tests/boardPersistenceDomain.test.ts`

- [ ] **Step 1: Append validation precedence, immutability, and `eventsForCard` suites to `tests/boardPersistenceDomain.test.ts`**

```ts
describe('applyBoardCommand validation order, immutability, and eventsForCard', () => {
  test('enforces domain-first error precedence and rejects blank/empty nowIso on all 9 logged commands (including no-op assign/unassign)', () => {
    const full = boardOf(
      { userLabel: 'Ann' },
      makeTask('a', 'todo', { assigneeProjectId: 'p1', parentIds: ['p'] }),
      makeTask('p', 'todo'),
      makeTask('b', 'todo'),
    );
    const noLabel = boardOf({}, makeTask('a', 'todo'));

    // createCard order: title -> Unknown column -> Card id already exists -> Card id is required -> Timestamp is required
    expect(() =>
      applyBoardCommand(full, {
        type: 'createCard',
        input: { id: ' ', title: ' ', columnId: 'nope' as ColumnId, nowIso: ' ' },
      }),
    ).toThrow('Card title is required');
    expect(() =>
      applyBoardCommand(full, {
        type: 'createCard',
        input: { id: 'a', title: 'Ok', columnId: 'nope' as ColumnId, nowIso: ' ' },
      }),
    ).toThrow('Unknown column: nope');
    expect(() =>
      applyBoardCommand(full, {
        type: 'createCard',
        input: { id: 'a', title: 'Ok', columnId: 'todo', nowIso: ' ' },
      }),
    ).toThrow('Card id already exists: a');
    expect(() =>
      applyBoardCommand(full, {
        type: 'createCard',
        input: { id: '   ', title: 'Ok', columnId: 'todo', nowIso: ' ' },
      }),
    ).toThrow('Card id is required');
    expect(() =>
      applyBoardCommand(full, {
        type: 'createCard',
        input: { id: 'fresh', title: 'Ok', columnId: 'todo', nowIso: '' },
      }),
    ).toThrow('Timestamp is required');

    // Domain errors precede Timestamp is required across remaining 8 logged commands
    const domainFirst: Array<{ cmd: BoardCommand; msg: string }> = [
      {
        cmd: { type: 'updateCard', input: { id: 'a', title: ' ', description: '', priorityText: '', nowIso: ' ' } },
        msg: 'Card title is required',
      },
      {
        cmd: { type: 'moveCard', input: { id: 'a', columnId: 'todo', nowIso: '' } },
        msg: 'Card already in column: todo',
      },
      {
        cmd: { type: 'addComment', input: { id: 'a', text: 'Hi', nowIso: '' } },
        msg: 'User label is not set',
      },
      {
        cmd: { type: 'setUserLabel', input: { label: '  ', nowIso: '' } },
        msg: 'User label is required',
      },
      {
        cmd: { type: 'setCardAssignee', input: { id: 'a', projectId: '  ', nowIso: '' } },
        msg: 'Project id is required',
      },
      {
        cmd: { type: 'clearCardAssignee', input: { id: 'missing', nowIso: '' } },
        msg: 'Card not found: missing',
      },
      {
        cmd: { type: 'linkCardParent', input: { childId: 'a', parentId: 'a', nowIso: '' } },
        msg: 'Card cannot depend on itself: a',
      },
      {
        cmd: { type: 'unlinkCardParent', input: { childId: 'a', parentId: 'b', nowIso: '' } },
        msg: 'Parent link not found: b',
      },
    ];
    for (const item of domainFirst) {
      const targetBoard = item.cmd.type === 'addComment' ? noLabel : full;
      expect(() => applyBoardCommand(targetBoard, item.cmd)).toThrow(item.msg);
    }

    // Valid domain inputs still require non-blank nowIso, even on no-op assignee repeats
    const timestampErrors: BoardCommand[] = [
      { type: 'updateCard', input: { id: 'a', title: 'T', description: '', priorityText: '', nowIso: '   ' } },
      { type: 'moveCard', input: { id: 'a', columnId: 'ready', nowIso: '' } },
      { type: 'addComment', input: { id: 'a', text: 'Hi', nowIso: ' ' } },
      { type: 'setUserLabel', input: { label: 'Ann', nowIso: '\t' } },
      { type: 'setCardAssignee', input: { id: 'a', projectId: 'p1', nowIso: '' } },
      { type: 'clearCardAssignee', input: { id: 'b', nowIso: '   ' } },
      { type: 'linkCardParent', input: { childId: 'b', parentId: 'p', nowIso: '' } },
      { type: 'unlinkCardParent', input: { childId: 'a', parentId: 'p', nowIso: '' } },
    ];
    for (const cmd of timestampErrors) {
      expect(() => applyBoardCommand(full, cmd)).toThrow('Timestamp is required');
    }
  });

  test('never mutates input board or command across succeeding and throwing calls', () => {
    const board = boardOf(
      { userLabel: 'Ann', filters: { search: 'a' } },
      makeTask('a', 'todo', { comments: [], assigneeProjectId: 'p1', parentIds: ['p'] }),
      makeTask('p', 'todo'),
    );
    const boardSnap = structuredClone(board);

    const commands: BoardCommand[] = [
      { type: 'createCard', input: { id: 'c', title: 'C', columnId: 'todo', nowIso: NOW_ISO } },
      { type: 'updateCard', input: { id: 'a', title: 'A2', description: 'D', priorityText: '1', nowIso: NOW_ISO } },
      { type: 'moveCard', input: { id: 'p', columnId: 'done', nowIso: NOW_ISO } },
      { type: 'addComment', input: { id: 'a', text: 'Hi', nowIso: NOW_ISO } },
      { type: 'setUserLabel', input: { label: 'Bob', nowIso: NOW_ISO } },
      { type: 'setCardAssignee', input: { id: 'a', projectId: 'p2', nowIso: NOW_ISO } },
      { type: 'clearCardAssignee', input: { id: 'a', nowIso: NOW_ISO } },
      { type: 'linkCardParent', input: { childId: 'p', parentId: 'a', nowIso: NOW_ISO } },
      { type: 'unlinkCardParent', input: { childId: 'a', parentId: 'p', nowIso: NOW_ISO } },
      { type: 'setBoardFilters', input: { search: '' } },
      { type: 'createCard', input: { id: 'x', title: ' ', columnId: 'todo', nowIso: NOW_ISO } },
    ];
    for (const cmd of commands) {
      const cmdSnap = structuredClone(cmd);
      try {
        applyBoardCommand(board, cmd);
      } catch {
        // Expected on invalid commands.
      }
      expect(board).toEqual(boardSnap);
      expect(cmd).toEqual(cmdSnap);
    }
  });

  test('eventsForCard keeps append order without sorting timestamps, drops board.user_label_set, and includes link/unlink for both child and parent', () => {
    const journal: readonly BoardEvent[] = [
      { kind: 'board.user_label_set', userLabel: 'Ann', timestamp: '2026-12-04T09:00:00.000Z' },
      { kind: 'card.created', cardId: 'p', columnId: 'todo', timestamp: '2026-12-04T05:00:00.000Z' },
      { kind: 'card.created', cardId: 'c', columnId: 'ready', timestamp: '2026-12-04T04:00:00.000Z' },
      { kind: 'card.linked', cardId: 'c', parentId: 'p', timestamp: '2026-12-04T01:00:00.000Z' },
      { kind: 'card.unlinked', cardId: 'c', parentId: 'p', timestamp: '2026-12-04T02:00:00.000Z' },
      { kind: 'card.commented', cardId: 'other', author: 'Ann', timestamp: '2026-12-04T03:00:00.000Z' },
    ];
    const forChild: readonly CardEvent[] = eventsForCard(journal, 'c');
    const forParent: readonly CardEvent[] = eventsForCard(journal, 'p');

    expect(forChild).toEqual([journal[2] as CardEvent, journal[3] as CardEvent, journal[4] as CardEvent]);
    expect(forParent).toEqual([journal[1] as CardEvent, journal[3] as CardEvent, journal[4] as CardEvent]);
    expect(eventsForCard(journal, 'none')).toEqual([]);
  });
});
```

- [ ] **Step 2: Run Part 2 tests (expect red)**

Run: `bun test tests/boardPersistenceDomain.test.ts` and record failure details. Tick `1.1b` in `tasks.md`.

### Task 1.2: Implement `src/domain/events.ts` and export via `src/domain/index.ts` (green)

**Files:**
- Create: `src/domain/events.ts`
- Modify: `src/domain/index.ts`

- [ ] **Step 1: Create `src/domain/events.ts` (zero forbidden tokens in code or comments)**

```ts
import {
  type AddCommentInput,
  addComment,
  type BoardState,
  type ClearCardAssigneeInput,
  type ColumnId,
  type CreateCardInput,
  clearCardAssignee,
  createCard,
  type LinkCardParentInput,
  linkCardParent,
  type MoveCardInput,
  moveCard,
  type SetBoardFiltersInput,
  type SetCardAssigneeInput,
  type SetUserLabelInput,
  setBoardFilters,
  setCardAssignee,
  setUserLabel,
  type TaskCard,
  type UnlinkCardParentInput,
  type UpdateCardInput,
  unlinkCardParent,
  updateCard,
} from './board.ts';

export type CardUpdatedField = 'title' | 'description' | 'priority';

export const CARD_UPDATED_FIELDS: readonly CardUpdatedField[] = [
  'title',
  'description',
  'priority',
];

export type BoardEvent =
  | {
      readonly kind: 'card.created';
      readonly cardId: string;
      readonly columnId: ColumnId;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'card.updated';
      readonly cardId: string;
      readonly changedFields?: readonly CardUpdatedField[];
      readonly timestamp: string;
    }
  | {
      readonly kind: 'card.moved';
      readonly cardId: string;
      readonly fromColumnId: ColumnId;
      readonly toColumnId: ColumnId;
      readonly cascade?: true;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'card.commented';
      readonly cardId: string;
      readonly author: string;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'board.user_label_set';
      readonly userLabel: string;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'card.assigned';
      readonly cardId: string;
      readonly projectId: string;
      readonly previousProjectId?: string;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'card.unassigned';
      readonly cardId: string;
      readonly previousProjectId: string;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'card.linked';
      readonly cardId: string;
      readonly parentId: string;
      readonly timestamp: string;
    }
  | {
      readonly kind: 'card.unlinked';
      readonly cardId: string;
      readonly parentId: string;
      readonly timestamp: string;
    };

export type CardEvent = Exclude<BoardEvent, { readonly kind: 'board.user_label_set' }>;

export type SetUserLabelCommandInput = SetUserLabelInput & { readonly nowIso: string };

export type BoardCommand =
  | { readonly type: 'createCard'; readonly input: CreateCardInput }
  | { readonly type: 'updateCard'; readonly input: UpdateCardInput }
  | { readonly type: 'moveCard'; readonly input: MoveCardInput }
  | { readonly type: 'addComment'; readonly input: AddCommentInput }
  | { readonly type: 'setUserLabel'; readonly input: SetUserLabelCommandInput }
  | { readonly type: 'setCardAssignee'; readonly input: SetCardAssigneeInput }
  | { readonly type: 'clearCardAssignee'; readonly input: ClearCardAssigneeInput }
  | { readonly type: 'linkCardParent'; readonly input: LinkCardParentInput }
  | { readonly type: 'unlinkCardParent'; readonly input: UnlinkCardParentInput }
  | { readonly type: 'setBoardFilters'; readonly input: SetBoardFiltersInput };

export interface BoardCommandResult {
  readonly board: BoardState;
  readonly events: readonly BoardEvent[];
}

function requireTimestamp(nowIso: string): string {
  if (nowIso.trim() === '') {
    throw new Error('Timestamp is required');
  }
  return nowIso;
}

function requireCard(tasks: readonly TaskCard[], id: string): TaskCard {
  const found = tasks.find((task) => task.id === id);
  if (found === undefined) {
    throw new Error(`Card not found: ${id}`);
  }
  return found;
}

function requireUserLabel(label: string | undefined): string {
  if (label === undefined || label.trim() === '') {
    throw new Error('User label is not set');
  }
  return label;
}

function changedCardFields(prev: TaskCard, next: TaskCard): readonly CardUpdatedField[] {
  const changed: CardUpdatedField[] = [];
  if (prev.title !== next.title) {
    changed.push('title');
  }
  if (prev.description !== next.description) {
    changed.push('description');
  }
  if (prev.priority !== next.priority) {
    changed.push('priority');
  }
  return changed;
}

function cascadeDirectChildren(
  prev: BoardState,
  next: BoardState,
  parentId: string,
  timestamp: string,
): CardEvent[] {
  const prevColumns = new Map<string, ColumnId>(prev.tasks.map((task) => [task.id, task.columnId]));
  const out: CardEvent[] = [];
  for (const task of next.tasks) {
    if (task.id === parentId || !(task.parentIds?.includes(parentId) ?? false)) {
      continue;
    }
    const beforeCol = prevColumns.get(task.id);
    if (beforeCol !== undefined && beforeCol !== task.columnId) {
      out.push({
        kind: 'card.moved',
        cardId: task.id,
        fromColumnId: beforeCol,
        toColumnId: task.columnId,
        cascade: true,
        timestamp,
      });
    }
  }
  return out;
}

function cascadeChildColumn(
  prev: BoardState,
  next: BoardState,
  childId: string,
  timestamp: string,
): CardEvent[] {
  const beforeChild = requireCard(prev.tasks, childId);
  const afterChild = requireCard(next.tasks, childId);
  if (beforeChild.columnId === afterChild.columnId) {
    return [];
  }
  return [
    {
      kind: 'card.moved',
      cardId: childId,
      fromColumnId: beforeChild.columnId,
      toColumnId: afterChild.columnId,
      cascade: true,
      timestamp,
    },
  ];
}

export function applyBoardCommand(board: BoardState, command: BoardCommand): BoardCommandResult {
  switch (command.type) {
    case 'createCard': {
      const next = createCard(board, command.input);
      if (command.input.id.trim() === '') {
        throw new Error('Card id is required');
      }
      const timestamp = requireTimestamp(command.input.nowIso);
      return {
        board: next,
        events: [
          {
            kind: 'card.created',
            cardId: command.input.id,
            columnId: command.input.columnId,
            timestamp,
          },
        ],
      };
    }
    case 'updateCard': {
      const prevCard = requireCard(board.tasks, command.input.id);
      const next = updateCard(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      const nextCard = requireCard(next.tasks, command.input.id);
      const changed = changedCardFields(prevCard, nextCard);
      return {
        board: next,
        events: [
          {
            kind: 'card.updated',
            cardId: command.input.id,
            ...(changed.length === 0 ? {} : { changedFields: changed }),
            timestamp,
          },
        ],
      };
    }
    case 'moveCard': {
      const prevCard = requireCard(board.tasks, command.input.id);
      const next = moveCard(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      return {
        board: next,
        events: [
          {
            kind: 'card.moved',
            cardId: command.input.id,
            fromColumnId: prevCard.columnId,
            toColumnId: command.input.columnId,
            timestamp,
          },
          ...cascadeDirectChildren(board, next, command.input.id, timestamp),
        ],
      };
    }
    case 'addComment': {
      const next = addComment(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      return {
        board: next,
        events: [
          {
            kind: 'card.commented',
            cardId: command.input.id,
            author: requireUserLabel(board.userLabel),
            timestamp,
          },
        ],
      };
    }
    case 'setUserLabel': {
      const next = setUserLabel(board, { label: command.input.label });
      const timestamp = requireTimestamp(command.input.nowIso);
      return {
        board: next,
        events: [
          {
            kind: 'board.user_label_set',
            userLabel: requireUserLabel(next.userLabel),
            timestamp,
          },
        ],
      };
    }
    case 'setCardAssignee': {
      const prevAssignee = requireCard(board.tasks, command.input.id).assigneeProjectId;
      const next = setCardAssignee(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      const nextAssignee = requireCard(next.tasks, command.input.id).assigneeProjectId;
      if (nextAssignee === undefined) {
        throw new Error('Project id is required');
      }
      if (prevAssignee === nextAssignee) {
        return { board: next, events: [] };
      }
      return {
        board: next,
        events: [
          {
            kind: 'card.assigned',
            cardId: command.input.id,
            projectId: nextAssignee,
            ...(prevAssignee === undefined ? {} : { previousProjectId: prevAssignee }),
            timestamp,
          },
        ],
      };
    }
    case 'clearCardAssignee': {
      const prevAssignee = requireCard(board.tasks, command.input.id).assigneeProjectId;
      const next = clearCardAssignee(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      if (prevAssignee === undefined) {
        return { board: next, events: [] };
      }
      return {
        board: next,
        events: [
          {
            kind: 'card.unassigned',
            cardId: command.input.id,
            previousProjectId: prevAssignee,
            timestamp,
          },
        ],
      };
    }
    case 'linkCardParent': {
      const next = linkCardParent(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      return {
        board: next,
        events: [
          {
            kind: 'card.linked',
            cardId: command.input.childId,
            parentId: command.input.parentId,
            timestamp,
          },
          ...cascadeChildColumn(board, next, command.input.childId, timestamp),
        ],
      };
    }
    case 'unlinkCardParent': {
      const next = unlinkCardParent(board, command.input);
      const timestamp = requireTimestamp(command.input.nowIso);
      return {
        board: next,
        events: [
          {
            kind: 'card.unlinked',
            cardId: command.input.childId,
            parentId: command.input.parentId,
            timestamp,
          },
          ...cascadeChildColumn(board, next, command.input.childId, timestamp),
        ],
      };
    }
    case 'setBoardFilters': {
      return {
        board: setBoardFilters(board, command.input),
        events: [],
      };
    }
  }
}

export function eventsForCard(events: readonly BoardEvent[], cardId: string): readonly CardEvent[] {
  const out: CardEvent[] = [];
  for (const event of events) {
    if (event.kind === 'board.user_label_set') {
      continue;
    }
    if (
      event.cardId === cardId ||
      ((event.kind === 'card.linked' || event.kind === 'card.unlinked') && event.parentId === cardId)
    ) {
      out.push(event);
    }
  }
  return out;
}
```

- [ ] **Step 2: Export new domain API from `src/domain/index.ts`**

Add exports from `'./events.ts'` to `src/domain/index.ts`:
```ts
export {
  applyBoardCommand,
  type BoardCommand,
  type BoardCommandResult,
  type BoardEvent,
  CARD_UPDATED_FIELDS,
  type CardEvent,
  type CardUpdatedField,
  eventsForCard,
  type SetUserLabelCommandInput,
} from './events.ts';
```

- [ ] **Step 3: Verify green + full suite + typecheck + lint**

1. `bun test tests/boardPersistenceDomain.test.ts` (0 failures)
2. `bun test` (0 failures)
3. `bun run typecheck` (exit 0)
4. `bun run lint` (exit 0)
5. Tick `1.2` in `tasks.md`.

---

## Group 2: Test Support Host & Spy Extensions

### Task 2.1: Extend `tests/support/host.ts` (staying green)

**Files:**
- Modify: `tests/support/host.ts`

**Produces:**
- On `FakeHost`: `readonly deletes: string[]`, `deleteCalls: number`, optional `key?: string` filter on `nextGet`, `nextSet`, `nextDelete`.
- On `RendererSpy`: `readonly eventLogs: Array<readonly BoardEvent[]>`, `clearCalls: number`, `readonly retries: Array<() => void>`.

- [ ] **Step 1: Update `tests/support/host.ts`**

Import `type BoardEvent` from `'../../src/domain/index.ts'`. Replace step queue types and `FakeHost` / `fakeHost` / `RendererSpy` / `rendererSpy`:
```ts
type GetStep = () => Promise<JsonValue | undefined>;
type SetStep = () => Promise<void>;
type DeleteStep = () => Promise<void>;
interface KeyedStep<T> {
  readonly key: string | undefined;
  readonly step: T;
}

function shiftMatching<T>(queue: KeyedStep<T>[], key: string): T | undefined {
  const head = queue[0];
  if (head === undefined || (head.key !== undefined && head.key !== key)) {
    return undefined;
  }
  queue.shift();
  return head.step;
}

function cloneEvent(event: BoardEvent): BoardEvent {
  if (event.kind === 'card.updated' && event.changedFields !== undefined) {
    return { ...event, changedFields: [...event.changedFields] };
  }
  return { ...event };
}
```
Add on `FakeHost`:
- `readonly deletes: string[];`
- `deleteCalls: number;`
- `nextGet(step: GetStep, key?: string): void;`
- `nextSet(step: SetStep, key?: string): void;`
- `nextDelete(step: DeleteStep, key?: string): void;`

Inside `fakeHost`:
- `getSteps: KeyedStep<GetStep>[] = []`, `setSteps: KeyedStep<SetStep>[] = []`, `deleteSteps: KeyedStep<DeleteStep>[] = []`
- `deletes: []`, `deleteCalls: 0`
- `nextGet: (step, key) => { getSteps.push({ key, step }); }`
- `nextSet: (step, key) => { setSteps.push({ key, step }); }`
- `nextDelete: (step, key) => { deleteSteps.push({ key, step }); }`
- `storage.get`: `fake.getKeys.push(key); const step = shiftMatching(getSteps, key); return step ? step() : store.get(key);`
- `storage.set`: `fake.setCalls += 1; const step = shiftMatching(setSteps, key); if (step) { await step(); } store.set(key, value); fake.sets.push({ key, value });`
- `storage.delete`: `delete: async (key: string) => { fake.deleteCalls += 1; const step = shiftMatching(deleteSteps, key); if (step) { await step(); } store.delete(key); fake.deletes.push(key); }`

Inside `RendererSpy` / `rendererSpy()`:
- Track `eventLogs: Array<readonly BoardEvent[]> = []`, `retries: Array<() => void> = []`.
- Build `const spy = { renders, errors, projectStates, eventLogs, clearCalls: 0, retries, handlers: () => ..., renderer: { renderBoard: ..., renderEmpty: ..., renderError: (message: string, onRetry?: () => void) => { errors.push(message); if (onRetry !== undefined) { retries.push(onRetry); } }, clear: () => { spy.clearCalls += 1; }, setProjects: ..., setEvents: (events: readonly BoardEvent[]) => { eventLogs.push(events.map(cloneEvent)); } } }; return spy;` (keeping existing `renderBoard`, `renderEmpty`, `setProjects`, and `handlers()` behavior intact).

- [ ] **Step 2: Verify format, full test suite, typecheck, and lint**

1. `bun run format`
2. `bun test` (0 failures)
3. `bun run typecheck` (exit 0)
4. `bun run lint` (exit 0)
5. Tick `2.1` in `tasks.md`.

---

## Group 3: Two-Key Store Repository, Validation, 64 KiB Guard, and Rollback

### Task 3.1a: Create `tests/boardPersistenceStore.test.ts` Part 1 (red)

**Files:**
- Create: `tests/boardPersistenceStore.test.ts`

**Interfaces:**
- Consumes from `src/store/index.ts`: `BOARD_STORAGE_KEY`, `EVENT_LOG_STORAGE_KEY`, `type SaveBoardEventsOptions`, `createHostBoardRepository`, `deserializeEventLog`, `serializeEventLog`, `loadEvents` / `saveBoard` on repository.

- [ ] **Step 1: Write `tests/boardPersistenceStore.test.ts` (Part 1)**

```ts
import { describe, expect, test } from 'bun:test';
import { GUEST_STORAGE_VALUE_BYTES, type JsonValue } from '@openchamber/sdk';
import type { BoardEvent } from '../src/domain/index.ts';
import * as storeBarrel from '../src/store/index.ts';
import {
  BOARD_STORAGE_KEY,
  createHostBoardRepository,
  deserializeEventLog,
  EVENT_LOG_STORAGE_KEY,
  serializeEventLog,
} from '../src/store/index.ts';
import { fakeHost } from './support/host.ts';

describe('event log key, deserialization, and serialization', () => {
  test('exports EVENT_LOG_STORAGE_KEY and loads absent/empty event log without writing', async () => {
    expect(EVENT_LOG_STORAGE_KEY).toBe('kanban-flow.events');
    expect(storeBarrel.EVENT_LOG_STORAGE_KEY).toBe('kanban-flow.events');

    expect(deserializeEventLog(undefined)).toEqual([]);
    expect(deserializeEventLog({ events: [], extra: 1 } as unknown as JsonValue)).toEqual([]);

    const fake = fakeHost();
    const repo = createHostBoardRepository(fake.host.storage);
    expect(await repo.loadEvents(EVENT_LOG_STORAGE_KEY)).toEqual([]);
    expect(fake.getKeys).toEqual([EVENT_LOG_STORAGE_KEY]);
    expect(fake.setCalls).toBe(0);
    expect(fake.deleteCalls).toBe(0);
  });

  test('round-trips all 9 variants preserving whitespace verbatim, stripping unknown keys, keeping canonical keys, tolerating orphans, and loading oversize logs', async () => {
    const events: readonly BoardEvent[] = [
      { kind: 'card.created', cardId: ' gone ', columnId: 'todo', timestamp: ' T1 ' },
      { kind: 'card.updated', cardId: 'c1', changedFields: ['title', 'priority'], timestamp: 'T2' },
      { kind: 'card.updated', cardId: 'c1', timestamp: 'T3' },
      { kind: 'card.moved', cardId: 'c1', fromColumnId: 'todo', toColumnId: 'ready', timestamp: 'T4' },
      { kind: 'card.moved', cardId: 'c1', fromColumnId: 'ready', toColumnId: 'todo', cascade: true, timestamp: 'T5' },
      { kind: 'card.commented', cardId: 'c1', author: ' Ann ', timestamp: 'T6' },
      { kind: 'card.assigned', cardId: 'c1', projectId: ' p1 ', timestamp: 'T7' },
      { kind: 'card.assigned', cardId: 'c1', projectId: 'p2', previousProjectId: ' p1 ', timestamp: 'T8' },
      { kind: 'card.unassigned', cardId: 'c1', previousProjectId: 'p2', timestamp: 'T9' },
      { kind: 'card.linked', cardId: 'c1', parentId: ' goneParent ', timestamp: 'T10' },
      { kind: 'card.unlinked', cardId: 'c1', parentId: ' goneParent ', timestamp: 'T11' },
      { kind: 'board.user_label_set', userLabel: ' Ann ', timestamp: 'T12' },
    ];
    const encoded = serializeEventLog(events) as { events: Array<Record<string, unknown>> };
    expect(Object.keys(encoded.events[0] ?? {})).toEqual(['kind', 'cardId', 'columnId', 'timestamp']);
    expect(Object.keys(encoded.events[1] ?? {})).toEqual(['kind', 'cardId', 'changedFields', 'timestamp']);
    expect(Object.keys(encoded.events[2] ?? {})).toEqual(['kind', 'cardId', 'timestamp']);
    expect(Object.keys(encoded.events[3] ?? {})).toEqual(['kind', 'cardId', 'fromColumnId', 'toColumnId', 'timestamp']);
    expect(Object.keys(encoded.events[4] ?? {})).toEqual([
      'kind',
      'cardId',
      'fromColumnId',
      'toColumnId',
      'cascade',
      'timestamp',
    ]);
    expect(Object.keys(encoded.events[5] ?? {})).toEqual(['kind', 'cardId', 'author', 'timestamp']);
    expect(Object.keys(encoded.events[6] ?? {})).toEqual(['kind', 'cardId', 'projectId', 'timestamp']);
    expect(Object.keys(encoded.events[7] ?? {})).toEqual([
      'kind',
      'cardId',
      'projectId',
      'previousProjectId',
      'timestamp',
    ]);
    expect(Object.keys(encoded.events[8] ?? {})).toEqual(['kind', 'cardId', 'previousProjectId', 'timestamp']);
    expect(Object.keys(encoded.events[9] ?? {})).toEqual(['kind', 'cardId', 'parentId', 'timestamp']);
    expect(Object.keys(encoded.events[10] ?? {})).toEqual(['kind', 'cardId', 'parentId', 'timestamp']);
    expect(Object.keys(encoded.events[11] ?? {})).toEqual(['kind', 'userLabel', 'timestamp']);

    // Unknown per-event fields (including cascade on card.created) are stripped cleanly
    const withUnknown = {
      events: [
        { kind: 'card.created', cardId: 'c1', columnId: 'todo', timestamp: 'T1', cascade: false, extra: 1 },
        ...encoded.events.slice(1).map((entry) => ({ ...entry, unknownKey: true })),
      ],
    } as unknown as JsonValue;
    const roundTripped = deserializeEventLog(withUnknown);
    expect(roundTripped).toEqual([{ kind: 'card.created', cardId: 'c1', columnId: 'todo', timestamp: 'T1' }, ...events.slice(1)]);
    expect('cascade' in (roundTripped[0] ?? {})).toBe(false);
    expect(JSON.stringify(serializeEventLog(roundTripped))).toBe(
      JSON.stringify(serializeEventLog([{ kind: 'card.created', cardId: 'c1', columnId: 'todo', timestamp: 'T1' }, ...events.slice(1)])),
    );

    // Oversize valid log still loads on read
    const bigRaw = serializeEventLog([
      { kind: 'card.created', cardId: 'big-id', columnId: 'todo', timestamp: 't'.repeat(GUEST_STORAGE_VALUE_BYTES) },
    ]);
    const bigHost = fakeHost(new Map([[EVENT_LOG_STORAGE_KEY, bigRaw]]));
    expect(await createHostBoardRepository(bigHost.host.storage).loadEvents(EVENT_LOG_STORAGE_KEY)).toHaveLength(1);
  });

  test('rejects invalid payloads, non-object entries, and malformed variant fields', async () => {
    for (const top of [null, [], 'bad', 42, {}, { events: null }, { events: 'bad' }]) {
      expect(() => deserializeEventLog(top as unknown as JsonValue)).toThrow('Invalid event log in storage');
      const fake = fakeHost(new Map([[EVENT_LOG_STORAGE_KEY, top as unknown as JsonValue]]));
      await expect(createHostBoardRepository(fake.host.storage).loadEvents(EVENT_LOG_STORAGE_KEY)).rejects.toThrow(
        'Invalid event log in storage',
      );
    }

    for (const nonObj of [null, [], 42, 'str']) {
      expect(() => deserializeEventLog({ events: [nonObj] } as unknown as JsonValue)).toThrow(
        'Invalid event record: expected object',
      );
      expect(() => serializeEventLog([nonObj] as unknown as readonly BoardEvent[])).toThrow(
        'Invalid event log in storage',
      );
    }

    const malformed: unknown[] = [
      { kind: 'card.unknown', cardId: 'c1', timestamp: 'T' },
      { kind: 'card.created', cardId: ' ', columnId: 'todo', timestamp: 'T' },
      { kind: 'card.created', cardId: 7, columnId: 'todo', timestamp: 'T' },
      { kind: 'card.created', cardId: 'c1', timestamp: 'T' },
      { kind: 'card.created', cardId: 'c1', columnId: 'nope', timestamp: 'T' },
      { kind: 'card.created', cardId: 'c1', columnId: 'todo', timestamp: '   ' },
      { kind: 'card.updated', cardId: 'c1', changedFields: [], timestamp: 'T' },
      { kind: 'card.updated', cardId: 'c1', changedFields: ['description', 'title'], timestamp: 'T' },
      { kind: 'card.updated', cardId: 'c1', changedFields: ['title', 'title'], timestamp: 'T' },
      { kind: 'card.updated', cardId: 'c1', changedFields: 'title', timestamp: 'T' },
      { kind: 'card.moved', cardId: 'c1', fromColumnId: 'todo', toColumnId: 'todo', timestamp: 'T' },
      { kind: 'card.moved', cardId: 'c1', fromColumnId: 'nope', toColumnId: 'todo', timestamp: 'T' },
      { kind: 'card.moved', cardId: 'c1', fromColumnId: 'todo', toColumnId: 'ready', cascade: false, timestamp: 'T' },
      { kind: 'card.moved', cardId: 'c1', fromColumnId: 'todo', toColumnId: 'ready', cascade: 'true', timestamp: 'T' },
      { kind: 'card.moved', cardId: 'c1', fromColumnId: 'todo', toColumnId: 'running', cascade: true, timestamp: 'T' },
      { kind: 'card.moved', cardId: 'c1', fromColumnId: 'done', toColumnId: 'archived', cascade: true, timestamp: 'T' },
      { kind: 'card.commented', cardId: 'c1', author: 1, timestamp: 'T' },
      { kind: 'card.commented', cardId: 'c1', author: '   ', timestamp: 'T' },
      { kind: 'card.assigned', cardId: 'c1', projectId: ' ', timestamp: 'T' },
      { kind: 'card.assigned', cardId: 'c1', projectId: 'p1', previousProjectId: '  ', timestamp: 'T' },
      { kind: 'card.assigned', cardId: 'c1', projectId: 'p1', previousProjectId: 7, timestamp: 'T' },
      { kind: 'card.assigned', cardId: 'c1', projectId: 'p1', previousProjectId: 'p1', timestamp: 'T' },
      { kind: 'card.unassigned', cardId: 'c1', timestamp: 'T' },
      { kind: 'card.unassigned', cardId: 'c1', previousProjectId: ' ', timestamp: 'T' },
      { kind: 'card.unassigned', cardId: 'c1', previousProjectId: 9, timestamp: 'T' },
      { kind: 'card.linked', cardId: 'c1', parentId: 'c1', timestamp: 'T' },
      { kind: 'card.unlinked', cardId: 'c1', parentId: 'c1', timestamp: 'T' },
      { kind: 'card.unlinked', cardId: 'c1', parentId: ' ', timestamp: 'T' },
      { kind: 'board.user_label_set', userLabel: '   ', timestamp: 'T' },
      { kind: 'board.user_label_set', userLabel: 'Ann', cardId: 'c1', timestamp: 'T' },
    ];
    for (const item of malformed) {
      expect(() => deserializeEventLog({ events: [item] } as unknown as JsonValue)).toThrow(
        'Invalid event record: malformed fields',
      );
      expect(() => serializeEventLog([item] as unknown as readonly BoardEvent[])).toThrow(
        'Invalid event log in storage',
      );
    }

    // Explicit undefined optional fields fail deserializeEventLog but are cleanly omitted by serializeEventLog
    const undefinedOptionals: readonly BoardEvent[] = [
      { kind: 'card.updated', cardId: 'c1', changedFields: undefined, timestamp: 'T' },
      { kind: 'card.moved', cardId: 'c1', fromColumnId: 'todo', toColumnId: 'ready', cascade: undefined, timestamp: 'T' } as unknown as BoardEvent,
      { kind: 'card.assigned', cardId: 'c1', projectId: 'p1', previousProjectId: undefined, timestamp: 'T' },
    ];
    for (const item of undefinedOptionals) {
      expect(() => deserializeEventLog({ events: [item] } as unknown as JsonValue)).toThrow(
        'Invalid event record: malformed fields',
      );
    }
    const serializedOmitted = serializeEventLog(undefinedOptionals) as {
      events: Array<Record<string, unknown>>;
    };
    expect(Object.keys(serializedOmitted.events[0] ?? {})).toEqual(['kind', 'cardId', 'timestamp']);
    expect(Object.keys(serializedOmitted.events[1] ?? {})).toEqual([
      'kind',
      'cardId',
      'fromColumnId',
      'toColumnId',
      'timestamp',
    ]);
    expect(Object.keys(serializedOmitted.events[2] ?? {})).toEqual([
      'kind',
      'cardId',
      'projectId',
      'timestamp',
    ]);

    for (const badArray of [null, 'x', 42, {}, { events: null }, { events: 'bad' }]) {
      expect(() => serializeEventLog(badArray as unknown as readonly BoardEvent[])).toThrow(
        'Invalid event log in storage',
      );
    }
  });
});
```

- [ ] **Step 2: Run Part 1 store tests (expect red)**

Run: `bun test tests/boardPersistenceStore.test.ts` (expect compilation/export failure). Tick `3.1a` in `tasks.md`.

### Task 3.1b: Extend `tests/boardPersistenceStore.test.ts` Part 2 (red)

**Files:**
- Modify: `tests/boardPersistenceStore.test.ts`

- [ ] **Step 1: Append two-key `saveBoard`, size guard, and rollback tests to `tests/boardPersistenceStore.test.ts`**

```ts
import { deserializeBoardState, serializeBoardState } from '../src/store/index.ts';
import { boardOf, seedCard } from './support/host.ts';
```
Add imports cleanly at the top of `tests/boardPersistenceStore.test.ts`, then append:
```ts
describe('two-key saveBoard, 64 KiB guards, and rollback', () => {
  const evt = (id: string): BoardEvent => ({
    kind: 'card.created',
    cardId: id,
    columnId: 'todo',
    timestamp: '2026-12-04T00:00:00.000Z',
  });

  test('validates eventsKey and appendedEvents before .length and keeps omitted/empty single-key', async () => {
    const validBoard = boardOf(seedCard('a', 'todo'));

    for (const badKey of ['', '   ', BOARD_STORAGE_KEY, 7 as unknown as string]) {
      for (const appendedEvents of [[evt('a')], []] as const) {
        const fake = fakeHost();
        const repo = createHostBoardRepository(fake.host.storage);
        await expect(
          repo.saveBoard(BOARD_STORAGE_KEY, validBoard, { eventsKey: badKey, appendedEvents }),
        ).rejects.toThrow('Invalid event log storage key');
        expect(fake.getKeys).toEqual([]);
        expect(fake.setCalls).toBe(0);
      }
    }

    const badEvtFake = fakeHost();
    await expect(
      createHostBoardRepository(badEvtFake.host.storage).saveBoard(BOARD_STORAGE_KEY, validBoard, {
        eventsKey: EVENT_LOG_STORAGE_KEY,
        appendedEvents: [{ kind: 'bad' } as unknown as BoardEvent],
      }),
    ).rejects.toThrow('Invalid event log in storage');
    expect(badEvtFake.getKeys).toEqual([]);
    expect(badEvtFake.setCalls).toBe(0);

    // Omitted and empty appendedEvents write only BOARD_STORAGE_KEY and return undefined
    const omittedFake = fakeHost();
    expect(await createHostBoardRepository(omittedFake.host.storage).saveBoard(BOARD_STORAGE_KEY, validBoard)).toBeUndefined();
    expect(omittedFake.getKeys).toEqual([]);
    expect(omittedFake.sets.map((s) => s.key)).toEqual([BOARD_STORAGE_KEY]);

    const emptyFake = fakeHost();
    expect(
      await createHostBoardRepository(emptyFake.host.storage).saveBoard(BOARD_STORAGE_KEY, validBoard, {
        eventsKey: EVENT_LOG_STORAGE_KEY,
        appendedEvents: [],
      }),
    ).toBeUndefined();
    expect(emptyFake.getKeys).toEqual([]);
    expect(emptyFake.sets.map((s) => s.key)).toEqual([BOARD_STORAGE_KEY]);
  });

  test('rejects oversize board before reading eventsKey, rejects corrupt stored eventsKey, enforces combined 64 KiB boundary, and handles eventsKey write failure', async () => {
    const bigBoard = boardOf(seedCard('a', 'todo', 'x'.repeat(GUEST_STORAGE_VALUE_BYTES)));
    const bigFake = fakeHost();
    await expect(
      createHostBoardRepository(bigFake.host.storage).saveBoard(BOARD_STORAGE_KEY, bigBoard, {
        eventsKey: EVENT_LOG_STORAGE_KEY,
        appendedEvents: [evt('a')],
      }),
    ).rejects.toThrow(/^Board is too large for host storage: \d+ bytes, limit 65536$/);
    expect(bigFake.getKeys).toEqual([]);
    expect(bigFake.setCalls).toBe(0);

    const corruptFake = fakeHost(new Map([[EVENT_LOG_STORAGE_KEY, { events: null } as unknown as JsonValue]]));
    await expect(
      createHostBoardRepository(corruptFake.host.storage).saveBoard(BOARD_STORAGE_KEY, boardOf(seedCard('a', 'todo')), {
        eventsKey: EVENT_LOG_STORAGE_KEY,
        appendedEvents: [evt('a')],
      }),
    ).rejects.toThrow('Invalid event log in storage');
    expect(corruptFake.setCalls).toBe(0);

    // Multi-byte UTF-8 boundary + prior unknown-key normalization (exact limit vs +1 byte)
    const multiPrior = {
      events: [{ kind: 'card.created', cardId: 'prior', columnId: 'todo', timestamp: 'T0', extra: 'drop' }],
    } as unknown as JsonValue;
    const prefix = '{"events":[{"kind":"card.created","cardId":"prior","columnId":"todo","timestamp":"T0"},{"kind":"card.created","cardId":"ю","columnId":"todo","timestamp":"';
    const suffix = '"}]}';
    const baseBytes = new TextEncoder().encode(prefix + suffix).length;
    const exactTs = 'a'.repeat(GUEST_STORAGE_VALUE_BYTES - baseBytes);
    const exactEvent: BoardEvent = { kind: 'card.created', cardId: 'ю', columnId: 'todo', timestamp: exactTs };

    const exactFake = fakeHost(new Map([[EVENT_LOG_STORAGE_KEY, multiPrior]]));
    const saved = await createHostBoardRepository(exactFake.host.storage).saveBoard(
      BOARD_STORAGE_KEY,
      boardOf(seedCard('ю', 'todo')),
      { eventsKey: EVENT_LOG_STORAGE_KEY, appendedEvents: [exactEvent] },
    );
    expect(saved).toEqual([
      { kind: 'card.created', cardId: 'prior', columnId: 'todo', timestamp: 'T0' },
      exactEvent,
    ]);
    expect(exactFake.sets.map((s) => s.key)).toEqual([EVENT_LOG_STORAGE_KEY, BOARD_STORAGE_KEY]);

    const overEvent: BoardEvent = { ...exactEvent, timestamp: `${exactTs}b` };
    const overFake = fakeHost(new Map([[EVENT_LOG_STORAGE_KEY, multiPrior]]));
    await expect(
      createHostBoardRepository(overFake.host.storage).saveBoard(
        BOARD_STORAGE_KEY,
        boardOf(seedCard('ю', 'todo')),
        { eventsKey: EVENT_LOG_STORAGE_KEY, appendedEvents: [overEvent] },
      ),
    ).rejects.toThrow(`Event log is too large for host storage: ${String(GUEST_STORAGE_VALUE_BYTES + 1)} bytes, limit 65536`);
    expect(overFake.setCalls).toBe(0);
    expect(overFake.store.get(EVENT_LOG_STORAGE_KEY)).toEqual(multiPrior);

    // Events write failure leaves board untouched
    const evtFail = fakeHost();
    evtFail.nextSet(() => Promise.reject(new Error('events write down')), EVENT_LOG_STORAGE_KEY);
    await expect(
      createHostBoardRepository(evtFail.host.storage).saveBoard(BOARD_STORAGE_KEY, boardOf(seedCard('a', 'todo')), {
        eventsKey: EVENT_LOG_STORAGE_KEY,
        appendedEvents: [evt('a')],
      }),
    ).rejects.toThrow('events write down');
    expect(evtFail.store.has(BOARD_STORAGE_KEY)).toBe(false);
    expect(evtFail.store.has(EVENT_LOG_STORAGE_KEY)).toBe(false);
  });

  test('rolls back absent/present events on board failure (incl. reordered JSON keys), skips concurrent writes, and reports composite rollback errors', async () => {
    const board = boardOf(seedCard('a', 'todo'));

    // 1. Absent prior -> deletes eventsKey
    const absentFake = fakeHost();
    absentFake.nextSet(() => Promise.reject(new Error('board down')), BOARD_STORAGE_KEY);
    await expect(
      createHostBoardRepository(absentFake.host.storage).saveBoard(BOARD_STORAGE_KEY, board, {
        eventsKey: EVENT_LOG_STORAGE_KEY,
        appendedEvents: [evt('a')],
      }),
    ).rejects.toThrow('board down');
    expect(absentFake.store.has(EVENT_LOG_STORAGE_KEY)).toBe(false);
    expect(absentFake.deletes).toEqual([EVENT_LOG_STORAGE_KEY]);

    // 2. Existing prior + key-reordered readback -> restores priorEventsRaw
    const priorRaw = serializeEventLog([evt('old')]);
    const reorderedFake = fakeHost(new Map([[EVENT_LOG_STORAGE_KEY, priorRaw]]));
    const combinedReordered: JsonValue = {
      events: [
        { timestamp: '2026-12-04T00:00:00.000Z', columnId: 'todo', cardId: 'old', kind: 'card.created' },
        { timestamp: '2026-12-04T00:00:00.000Z', columnId: 'todo', cardId: 'new', kind: 'card.created' },
      ],
    };
    reorderedFake.nextGet(async () => priorRaw, EVENT_LOG_STORAGE_KEY);
    reorderedFake.nextGet(async () => combinedReordered, EVENT_LOG_STORAGE_KEY);
    reorderedFake.nextSet(() => Promise.reject(new Error('board down')), BOARD_STORAGE_KEY);
    await expect(
      createHostBoardRepository(reorderedFake.host.storage).saveBoard(BOARD_STORAGE_KEY, board, {
        eventsKey: EVENT_LOG_STORAGE_KEY,
        appendedEvents: [evt('new')],
      }),
    ).rejects.toThrow('board down');
    expect(reorderedFake.store.get(EVENT_LOG_STORAGE_KEY)).toEqual(priorRaw);
    expect(reorderedFake.deleteCalls).toBe(0);

    // 3. Concurrent write to eventsKey skips rollback and preserves concurrent payload
    const concurrentRaw = serializeEventLog([evt('concurrent')]);
    const concFake = fakeHost(new Map([[EVENT_LOG_STORAGE_KEY, priorRaw]]));
    concFake.nextSet(async () => {
      concFake.store.set(EVENT_LOG_STORAGE_KEY, concurrentRaw);
      throw new Error('board down');
    }, BOARD_STORAGE_KEY);
    await expect(
      createHostBoardRepository(concFake.host.storage).saveBoard(BOARD_STORAGE_KEY, board, {
        eventsKey: EVENT_LOG_STORAGE_KEY,
        appendedEvents: [evt('new')],
      }),
    ).rejects.toThrow('board down');
    expect(concFake.store.get(EVENT_LOG_STORAGE_KEY)).toEqual(concurrentRaw);
    expect(concFake.deleteCalls).toBe(0);

    // 4. Composite rollback errors on delete, set, and get (incl. non-Error reason)
    const delErrFake = fakeHost();
    delErrFake.nextSet(() => Promise.reject('board str fail'), BOARD_STORAGE_KEY);
    delErrFake.nextDelete(() => Promise.reject(new Error('del fail')), EVENT_LOG_STORAGE_KEY);
    await expect(
      createHostBoardRepository(delErrFake.host.storage).saveBoard(BOARD_STORAGE_KEY, board, {
        eventsKey: EVENT_LOG_STORAGE_KEY,
        appendedEvents: [evt('a')],
      }),
    ).rejects.toThrow('Board write failed: board str fail; event log rollback failed: del fail');

    const setErrFake = fakeHost(new Map([[EVENT_LOG_STORAGE_KEY, priorRaw]]));
    setErrFake.nextSet(() => Promise.reject(new Error('board err')), BOARD_STORAGE_KEY);
    setErrFake.nextSet(() => Promise.reject('restore failed'), EVENT_LOG_STORAGE_KEY);
    await expect(
      createHostBoardRepository(setErrFake.host.storage).saveBoard(BOARD_STORAGE_KEY, board, {
        eventsKey: EVENT_LOG_STORAGE_KEY,
        appendedEvents: [evt('a')],
      }),
    ).rejects.toThrow('Board write failed: board err; event log rollback failed: restore failed');

    const getErrFake = fakeHost(new Map([[EVENT_LOG_STORAGE_KEY, priorRaw]]));
    getErrFake.nextSet(() => Promise.reject(new Error('board err')), BOARD_STORAGE_KEY);
    getErrFake.nextGet(async () => priorRaw, EVENT_LOG_STORAGE_KEY);
    getErrFake.nextGet(() => Promise.reject(new Error('reread err')), EVENT_LOG_STORAGE_KEY);
    await expect(
      createHostBoardRepository(getErrFake.host.storage).saveBoard(BOARD_STORAGE_KEY, board, {
        eventsKey: EVENT_LOG_STORAGE_KEY,
        appendedEvents: [evt('a')],
      }),
    ).rejects.toThrow('Board write failed: board err; event log rollback failed: reread err');

    // Sanity check existing single-key board serialization compatibility
    expect(deserializeBoardState(serializeBoardState(board))).toEqual(board);
  });
});
```

- [ ] **Step 2: Run Part 2 store tests (expect red)**

Run: `bun test tests/boardPersistenceStore.test.ts` and record failure count/reasons. Tick `3.1b` in `tasks.md`.

### Task 3.2: Implement store event log & two-key `saveBoard` in `src/store/boardRepository.ts` & `src/store/index.ts` (green)

**Files:**
- Modify: `src/store/boardRepository.ts`
- Modify: `src/store/index.ts`

- [ ] **Step 1: Update `src/store/boardRepository.ts`**

Add `EVENT_LOG_STORAGE_KEY = 'kanban-flow.events'`, `SaveBoardEventsOptions`, update `BoardRepository`, import `BOARD_COLUMNS`, `type BoardEvent`, `type BoardFilters`, `type BoardState`, `CARD_UPDATED_FIELDS`, `type CardComment`, `type CardUpdatedField`, `type ColumnId`, `createEmptyBoard`, `findDependencyCycle`, `type TaskCard` from `'../domain/index.ts'`.

Add event validation/serialization helpers (canonical key order per variant; `jsonValuesEqual` and `messageOf` remain module-private):
```ts
export const EVENT_LOG_STORAGE_KEY = 'kanban-flow.events';

export interface SaveBoardEventsOptions {
  readonly eventsKey: string;
  readonly appendedEvents: readonly BoardEvent[];
}

export interface BoardRepository {
  loadBoard(storageKey: string): Promise<BoardState>;
  loadEvents(eventsKey: string): Promise<readonly BoardEvent[]>;
  saveBoard(
    storageKey: string,
    state: BoardState,
    eventsOptions?: SaveBoardEventsOptions,
  ): Promise<readonly BoardEvent[] | undefined>;
}
```
Validation helpers:
- `requireNonBlankString(value, errorMessage)`
- `parseChangedFields(raw, errorMessage, treatUndefinedAsAbsent)` checking `(treatUndefinedAsAbsent ? raw.changedFields !== undefined : 'changedFields' in raw)`, `Array.isArray`, length >= 1, every element valid `CardUpdatedField`, strictly increasing indices in `CARD_UPDATED_FIELDS`.
- `parseBoardEvent(raw, recordError, fieldError, treatUndefinedAsAbsent)`:
  - `!isRecord(raw)` throws `recordError`.
  - Helper `hasOptional(key: string): boolean`: returns `treatUndefinedAsAbsent ? raw[key] !== undefined : key in raw`.
  - Per `raw.kind`:
    - `'card.created'`: `cardId` (non-blank string), `columnId` (`isColumnId`), `timestamp` (non-blank string)
    - `'card.updated'`: `cardId`, optional `changedFields` (`hasOptional('changedFields')`), `timestamp`
    - `'card.moved'`: `cardId`, `fromColumnId`, `toColumnId` (`fromColumnId !== toColumnId`), optional `cascade` (`hasOptional('cascade')` -> must be `=== true` AND `((fromColumnId === 'todo' && toColumnId === 'ready') || (fromColumnId === 'ready' && toColumnId === 'todo'))`), `timestamp`
    - `'card.commented'`: `cardId`, `author` (non-blank string), `timestamp`
    - `'card.assigned'`: `cardId`, `projectId` (non-blank string), optional `previousProjectId` (`hasOptional('previousProjectId')` -> non-blank string `!== projectId`), `timestamp`
    - `'card.unassigned'`: `cardId`, `previousProjectId` (non-blank string), `timestamp`
    - `'card.linked'` | `'card.unlinked'`: `cardId`, `parentId` (non-blank string `!== cardId`), `timestamp`
    - `'board.user_label_set'`: reject `'cardId' in raw` (always, regardless of `treatUndefinedAsAbsent`), require non-blank `userLabel`, `timestamp`
    - Any other `kind`: throw `fieldError`.
- `deserializeEventLog(raw: JsonValue | undefined): readonly BoardEvent[]`:
  - `raw === undefined` -> `[]`.
  - `!isRecord(raw) || !Array.isArray(raw.events)` -> throw `new Error('Invalid event log in storage')`.
  - Map via `parseBoardEvent(item, 'Invalid event record: expected object', 'Invalid event record: malformed fields', false)`.
- `serializeEventLog(events: readonly BoardEvent[]): JsonValue`:
  - `!Array.isArray(events)` -> throw `new Error('Invalid event log in storage')`.
  - Parse every element via `parseBoardEvent(item, 'Invalid event log in storage', 'Invalid event log in storage', true)` (treating `undefined` `changedFields`/`cascade`/`previousProjectId` as absent) and emit canonical object key order per variant!
- Module-private `jsonValuesEqual(a: JsonValue | undefined, b: JsonValue | undefined): boolean` and `messageOf(reason: unknown): string`.
- Repository methods:
  - `loadEvents(eventsKey)`: `return deserializeEventLog(await storage.get(eventsKey));`
  - `saveBoard(storageKey, state, eventsOptions?)`:
    - Step 0: if `eventsOptions !== undefined`, check `typeof eventsOptions.eventsKey !== 'string' || eventsOptions.eventsKey.trim() === '' || eventsOptions.eventsKey === storageKey` -> throw `new Error('Invalid event log storage key')`, then `serializeEventLog(eventsOptions.appendedEvents)` (with `'Invalid event log in storage'`).
    - Step 1: `const boardValue = serializeBoardState(state);` + byte check (`Board is too large for host storage: ...`).
    - Step 2: if `eventsOptions === undefined || eventsOptions.appendedEvents.length === 0`, `await storage.set(storageKey, boardValue); return undefined;`.
    - Step 3: `const priorEventsRaw = await storage.get(eventsOptions.eventsKey); const priorEvents = deserializeEventLog(priorEventsRaw); const nextEvents = [...priorEvents, ...eventsOptions.appendedEvents]; const eventsValue = serializeEventLog(nextEvents);` + byte check (`Event log is too large for host storage: ...`).
    - Step 4: `await storage.set(eventsOptions.eventsKey, eventsValue);`
    - Step 5: `try { await storage.set(storageKey, boardValue); } catch (boardError) { try { const currentEventsRaw = await storage.get(eventsOptions.eventsKey); if (jsonValuesEqual(currentEventsRaw, eventsValue)) { if (priorEventsRaw === undefined) { await storage.delete(eventsOptions.eventsKey); } else { await storage.set(eventsOptions.eventsKey, priorEventsRaw); } } } catch (rollbackError) { throw new Error(\`Board write failed: \${messageOf(boardError)}; event log rollback failed: \${messageOf(rollbackError)}\`); } throw boardError; } return nextEvents;`

- [ ] **Step 2: Export ONLY public symbols from `src/store/index.ts`**

```ts
export {
  BOARD_STORAGE_KEY,
  type BoardRepository,
  createHostBoardRepository,
  deserializeBoardState,
  deserializeEventLog,
  EVENT_LOG_STORAGE_KEY,
  type SaveBoardEventsOptions,
  serializeBoardState,
  serializeEventLog,
} from './boardRepository.ts';
```

- [ ] **Step 3: Verify green + full suite + typecheck + lint**

1. `bun test tests/boardPersistenceStore.test.ts` (0 failures)
2. `bun test` (0 failures)
3. `bun run typecheck` (exit 0)
4. `bun run lint` (exit 0)
5. Tick `3.2` in `tasks.md`.

---

## Group 4: Test Helpers, Two-Key Command Queue, and Hydration

### Task 4.0: Extend `tests/support/host.ts` (`seedEvents`, `eventsOf`) and `tests/support/panel.ts` (`events*` helpers) (staying green)

**Files:**
- Modify: `tests/support/host.ts`
- Modify: `tests/support/panel.ts`

- [ ] **Step 1: Add `seedEvents` and `eventsOf` in `tests/support/host.ts`**

Import `type BoardEvent` from `'../../src/domain/index.ts'` and `deserializeEventLog`, `EVENT_LOG_STORAGE_KEY`, `serializeEventLog` from `'../../src/store/index.ts'`:
```ts
export function seedEvents(store: Map<string, JsonValue>, events: readonly BoardEvent[]): void {
  store.set(EVENT_LOG_STORAGE_KEY, serializeEventLog(events));
}

export function eventsOf(fake: FakeHost): readonly BoardEvent[] {
  return deserializeEventLog(fake.store.get(EVENT_LOG_STORAGE_KEY));
}
```

- [ ] **Step 2: Add `events*` helpers in `tests/support/panel.ts` (keep `panelButton` and `panelAllButtons` unchanged because `section.card-events` contains zero controls)**

```ts
export function eventsSection(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>('section.card-events');
}

export function eventsTitleText(root: HTMLElement): string | null {
  return root.querySelector('section.card-events .card-events-title')?.textContent ?? null;
}

export function eventsEmptyText(root: HTMLElement): string | null {
  return root.querySelector('section.card-events .card-event-empty')?.textContent ?? null;
}

export function eventItems(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>('section.card-events .card-event')];
}

export function eventSummaries(root: HTMLElement): string[] {
  return eventItems(root).map((item) => item.querySelector('.card-event-summary')?.textContent ?? '');
}

export function eventTimes(root: HTMLElement): HTMLTimeElement[] {
  return eventItems(root)
    .map((item) => item.querySelector<HTMLTimeElement>('time.card-event-time'))
    .filter((node): node is HTMLTimeElement => node !== null);
}
```

- [ ] **Step 3: Format, test, typecheck, and lint**

1. `bun run format`
2. `bun test` (0 failures)
3. `bun run typecheck` (exit 0)
4. `bun run lint` (exit 0)
5. Tick `4.0` in `tasks.md`.

### Task 4.1a: Update existing command & load suites for two-key reads/writes (red)

**Files:**
- Modify: `tests/surface.test.ts`
- Modify: `tests/createCard.test.ts`
- Modify: `tests/editCommand.test.ts`
- Modify: `tests/moveCommand.test.ts`
- Modify: `tests/movePrompt.test.ts`
- Modify: `tests/moveButtons.test.ts`
- Modify: `tests/commentCommand.test.ts`
- Modify: `tests/commentPanel.test.ts`
- Modify: `tests/assigneeCommand.test.ts`
- Modify: `tests/assigneePanelCommand.test.ts`
- Modify: `tests/cardDetail.test.ts`
- Modify: `tests/cardDependenciesCommand.test.ts`
- Modify: `tests/boardFiltersCommand.test.ts`

- [ ] **Step 1: Apply exact two-key expectations across all 13 test files**

1. `tests/surface.test.ts`:
   - Import `EVENT_LOG_STORAGE_KEY` from `'../src/store/index.ts'`.
   - Lines ~251–252 (`empty boards` test): `expect(panel.calls).toEqual([\`get:${BOARD_STORAGE_KEY}\`, \`get:${EVENT_LOG_STORAGE_KEY}\`])` (same for `page.calls`).
   - Line ~266 (`stale load`): `hostFor((key) => { if (key !== BOARD_STORAGE_KEY) return Promise.resolve(undefined); if (useFirst) { useFirst = false; return first; } return Promise.resolve({ tasks: [triageTask] } as unknown as JsonValue); })`.
   - Lines ~285 & ~296 (`foreign columns title`): key-gate `hostFor(async (key) => (key === BOARD_STORAGE_KEY ? payload : undefined))` and update `calls` to `[`get:${BOARD_STORAGE_KEY}`, `get:${EVENT_LOG_STORAGE_KEY}`]`.
   - Line ~301 (`another key`): `if (key === BOARD_STORAGE_KEY || key === EVENT_LOG_STORAGE_KEY) return undefined;`.
   - Line ~317 (`larger than host limit`): key-gate `async (key) => (key === BOARD_STORAGE_KEY ? ({ tasks: [bigTask] } as unknown as JsonValue) : undefined)`.
   - Lines ~328 & ~349 (`Error` / non-`Error` after a board): key-gate `hostFor` (`EVENT_LOG_STORAGE_KEY -> undefined`) AND extend both tests with real-renderer `loadEvents` failure cases after painting a board with an open create form, move prompt, and `section.card-detail` (verify `section.board-filters`, `nav.board-switcher`, `.board-columns`, `.card-move`, create form, and `section.card-detail` vanish, zero `set`/`delete` calls occur, and `Retry` issues `get:BOARD` then `get:EVENT`).
2. `tests/createCard.test.ts`:
   - Line ~135: `expect(fake.sets).toEqual([{ key: EVENT_LOG_STORAGE_KEY, value: serializeEventLog([{ kind: 'card.created', cardId: 'id-1', columnId: 'todo', timestamp: NOW_ISO }]) }, { key: BOARD_STORAGE_KEY, value: serializeBoardState(expected) }])`.
   - Lines ~151–153: `first.getKeys` -> `[BOARD_STORAGE_KEY, EVENT_LOG_STORAGE_KEY]`, `second.sets` length -> `2`.
   - Line ~186 (`write failure`): keep `setCalls: 1` when `eventsKey` first write rejects, and add separate `BOARD_STORAGE_KEY` failure case verifying `setCalls: 2` + `deleteCalls: 1` + `fake.store.has(EVENT_LOG_STORAGE_KEY) === false`.
   - Line ~408–409: `fake.getKeys` length -> `readsBefore + 2`, keep `fake.setCalls` -> `1` (blocked on `eventsKey`), add `expect(fake.sets).toHaveLength(0)`.
   - Lines ~852–853: `panelHost.sets` -> `2`, `pageHost.sets` -> `2`.
3. `tests/editCommand.test.ts`:
   - Line ~56: expect 2 sets `[EVENT_LOG_STORAGE_KEY, BOARD_STORAGE_KEY]` with `card.updated` (`changedFields: ['title', 'description', 'priority']`).
   - Line ~109: keep `setCalls: 1` on unkeyed `nextSet` (`eventsKey` write fails) + add separate `BOARD_STORAGE_KEY` failure verifying rollback!
   - Line ~160 (`edit without a change`): `fake.sets` length -> `2` (`changedFields` omitted on `card.updated`).
   - Lines ~183, ~191: `getsBefore + 2`, `fake.sets` length -> `4`.
   - Line ~256: keep `first.setCalls === 1` (`nextSet` blocks first write on `eventsKey`).
4. `tests/moveCommand.test.ts`:
   - Line ~80: `fake.sets` length `2` (`card.moved` then board).
   - Line ~143: keep `setCalls: 1` on `eventsKey` write error + add `BOARD_STORAGE_KEY` rollback assertion.
   - Line ~216: replace `expect(ready).toContain('moveCard(board')` with `expect(ready).toContain('applyBoardCommand')` and `expect(ready).toContain("type: 'moveCard'")`.
   - Line ~228: `fake.setCalls` -> `2` and assert `eventsOf(fake)` holds `[primary, cascade]`!
   - Lines ~244, ~245, ~250, ~258: `getsBefore + 2`, `setCalls: 1`, `getsBefore + 4`, `sets` length `4`.
   - Lines ~271, ~277, ~278: `getsBefore + 1` (fails on `Card not found: x` before reading events), `getsBefore + 3`, `sets` length `2`.
   - Lines ~301–304: `panelReads` delta `2`, `pageReads` delta `1`, `panelHost.setCalls + pageHost.setCalls` -> `2`, `panelHost.setCalls` -> `2`.
   - Lines ~361–362: `panelHost.sets` -> `2`, `pageHost.sets` -> `2`.
5. `tests/movePrompt.test.ts`:
   - Line ~596 and line ~606 KEEP `fake.setCalls` at `1` (unkeyed `nextSet` traps the first write, `eventsKey`); line ~612 keeps `readsBefore`; line ~615 becomes `readsBefore + 2`; line ~616 becomes `4`.
6. `tests/moveButtons.test.ts`:
   - Line ~106 `fake.setCalls` -> `2`.
7. `tests/commentCommand.test.ts`:
   - Lines ~49 & ~61: expect 2 sets `[EVENT_LOG_STORAGE_KEY, BOARD_STORAGE_KEY]` with `card.commented` and `board.user_label_set` (`timestamp: COMMENT_ISO`).
   - Lines ~70–71: `setCalls: 2`, `sets` length `2` (confirming `board.user_label_set` stamped with `deps.nowIso()` on repeat).
   - Lines ~132, ~142: keep `setCalls: 1` (unkeyed `nextSet` traps first write) + add `BOARD_STORAGE_KEY` rollback assertion.
   - Rename ~202 (`uses only the board and event log storage keys and only deletes on rollback`), update ~219–222 (`getKeys`/`sets` subset `{BOARD_STORAGE_KEY, EVENT_LOG_STORAGE_KEY}`, `[...store.keys()]` equals `[BOARD_STORAGE_KEY, EVENT_LOG_STORAGE_KEY]`, `keysDeleted` equals `[]`).
   - Lines ~237, ~238, ~244: `getsBefore + 2`, `setCalls: 1`, `getsBefore + 4`.
   - Line ~266: `fake.sets` length `2`. Line ~284: `setCalls: 2`. Line ~317: `panelHost.setCalls + pageHost.setCalls` -> `4`.
   - Overlapping cross-surface block (~lines 323–341): also assert `expect(deserializeEventLog(store.get(EVENT_LOG_STORAGE_KEY))).toEqual([{ kind: 'board.user_label_set', userLabel: 'Bob', timestamp: COMMENT_ISO }])` (the latest `EVENT_LOG_STORAGE_KEY` write determines the log).
8. `tests/commentPanel.test.ts`:
   - Line ~257 (`onSetUserLabel('Ann')`): `fake.setCalls` -> `2`.
   - Lines ~977–980: `panelHost.setCalls` -> `4`, `pageHost.setCalls` -> `4`, `every((entry) => entry.key === BOARD_STORAGE_KEY || entry.key === EVENT_LOG_STORAGE_KEY)`.
9. `tests/assigneeCommand.test.ts`:
   - Lines ~65–80: verify `card.assigned` and `card.unassigned` persist to `EVENT_LOG_STORAGE_KEY` + `BOARD_STORAGE_KEY` (`fake.sets` length `4`, `sets` & `getKeys` inside `{BOARD_STORAGE_KEY, EVENT_LOG_STORAGE_KEY}`, `[...store.keys()]` equals `[BOARD_STORAGE_KEY, EVENT_LOG_STORAGE_KEY]`).
   - Lines ~83–98 (`idempotent repeats`): before EACH no-op call (`p1 -> p1` and `clearedAgain`), capture `readsBeforeNoOp = fake.getKeys.length`, `setsBeforeNoOp = fake.sets.length`, and `logsBeforeNoOp = spy.eventLogs.length`; `p1 -> p1` writes ONLY `BOARD_STORAGE_KEY` (`1` set), `clearedOnce` writes BOTH (`+2`), `clearedAgain` writes ONLY `BOARD_STORAGE_KEY` (`+1`), total `setCalls === 4`, while for each no-op call `fake.getKeys.slice(readsBeforeNoOp)` and `fake.sets.slice(setsBeforeNoOp)` contain zero `EVENT_LOG_STORAGE_KEY` entries and `spy.eventLogs` keeps length `logsBeforeNoOp` (`deleteCalls === 0`).
   - Line ~142 (`write rejection` on clear): keep `setCalls: 1` (`nextSet` traps `eventsKey` first write) + verify no-op repeat never hits `eventsKey`.
   - Lines ~204–211: `getsBefore + 2`, `setCalls === 1`, after resolve `getsBefore + 4`.
10. `tests/assigneePanelCommand.test.ts`:
    - Line ~169 `fake.sets` -> `2`, line ~179 `fake.sets` -> `4`, line ~190 `fake.sets` -> `4`, line ~293 `fake.setCalls` -> `2`.
11. `tests/cardDetail.test.ts`:
    - Line ~228 `fake.sets` -> `2`, line ~323 `fake.sets` -> `2`, line ~346 stays `fake.setCalls === 1` + add `expect(fake.sets).toHaveLength(0)` while blocked.
12. `tests/cardDependenciesCommand.test.ts`:
    - Line ~57–59: `fake.sets` length `2`, keys `[EVENT_LOG_STORAGE_KEY, BOARD_STORAGE_KEY]`, `[...fake.store.keys()]` equals `[BOARD_STORAGE_KEY, EVENT_LOG_STORAGE_KEY]`, plus `eventsOf(fake)` check (`[card.linked, card.moved cascade: true]`).
    - Line ~71: `fake.sets` -> `4`.
    - Line ~176: `q.fake.setCalls` -> `4`.
    - Lines ~186–192: `getsBefore + 2`, `setCalls === 1`, after resolve `getsBefore + 4`, `setCalls === 4`.
    - Lines ~209, ~219: `panelHost.setCalls` -> `2`, `4`, plus before the stale `onLinkCardParent('x', 'y')` cycle error and stale `onUnlinkCardParent('y', 'x')` missing-link error, capture `readsBeforeFail = pageHost.getKeys.length` and assert `expect(pageHost.getKeys.slice(readsBeforeFail)).not.toContain(EVENT_LOG_STORAGE_KEY)` and `expect(pageHost.sets.filter((s) => s.key === EVENT_LOG_STORAGE_KEY)).toHaveLength(0)`.
13. `tests/boardFiltersCommand.test.ts`:
    - Record `readsAfterMount = fake.getKeys.length` and `logsBefore = spy.eventLogs.length` on `mount`; verify `onSetBoardFilters` produces zero `EVENT_LOG_STORAGE_KEY` reads in `fake.getKeys.slice(readsAfterMount)`, zero `EVENT_LOG_STORAGE_KEY` writes in `fake.sets`, zero `spy.eventLogs` additions; update line ~140 `fake.setCalls` (`3 -> 4` for follow-up `onCreateCard`).

- [ ] **Step 2: Run updated command suites (expect red)**

Run `bun test` across the modified files and record red failures. Tick `4.1a` in `tasks.md`.

### Task 4.1b: Create `tests/boardPersistenceCommand.test.ts` Part 1 — command/ready behavior & purity (red)

**Files:**
- Create: `tests/boardPersistenceCommand.test.ts`

- [ ] **Step 1: Write `tests/boardPersistenceCommand.test.ts` covering `boardReady` hydration, errors, host switching, oversize log, rollback, and source purity**

```ts
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { GUEST_STORAGE_VALUE_BYTES, type JsonValue } from '@openchamber/sdk';
import type { BoardEvent } from '../src/domain/index.ts';
import {
  BOARD_STORAGE_KEY,
  EVENT_LOG_STORAGE_KEY,
  serializeBoardState,
  serializeEventLog,
} from '../src/store/index.ts';
import { createBoardReady } from '../src/ui/boardReady.ts';
import { installDom, settle, UNUSED_HANDLERS } from './support/dom.ts';
import { SurfaceRenderer } from '../src/ui/surfaceRenderer.ts';
import {
  boardOf,
  boardWithLabel,
  counterDeps,
  deferred,
  eventsOf,
  fakeHost,
  rendererSpy,
  seedCard,
  seedEvents,
} from './support/host.ts';

const CMD_ISO = '2026-12-04T09:00:00.000Z';

describe('boardReady two-key hydration and command integration', () => {
  test('hydrates events after board, waits while loadEvents is pending, ignores stale resolve/reject (both newer ready and concurrent command), and handles Error/non-Error with zero [] fallback', async () => {
    const store = new Map<string, JsonValue>([
      [BOARD_STORAGE_KEY, serializeBoardState(boardOf(seedCard('a', 'todo')))],
    ]);
    const seeded: readonly BoardEvent[] = [
      { kind: 'card.created', cardId: 'a', columnId: 'todo', timestamp: CMD_ISO },
    ];
    seedEvents(store, seeded);

    // 1. Pending loadEvents renders nothing until both reads settle
    const pendingHost = fakeHost(store);
    const pendingEvents = deferred<JsonValue | undefined>();
    pendingHost.nextGet(() => pendingEvents.promise, EVENT_LOG_STORAGE_KEY);
    const spy = rendererSpy();
    const ready = createBoardReady(spy.renderer, { ...counterDeps(), nowIso: () => CMD_ISO });

    const firstLoad = ready(pendingHost.host);
    await settle();
    expect(spy.renders).toHaveLength(0);
    expect(spy.eventLogs).toHaveLength(0);
    expect(spy.errors).toHaveLength(0);
    expect(spy.clearCalls).toBe(0);

    pendingEvents.resolve(store.get(EVENT_LOG_STORAGE_KEY));
    await firstLoad;
    expect(spy.eventLogs).toEqual([seeded]);
    expect(spy.renders).toHaveLength(1);

    // 2. Stale loadEvents resolution AND rejection superseded by newer ready(host)
    // Wait a microtask/settle so stale1 actually consumes EVENT_LOG_STORAGE_KEY gate before newer starts!
    const staleResolve = deferred<JsonValue | undefined>();
    pendingHost.nextGet(() => staleResolve.promise, EVENT_LOG_STORAGE_KEY);
    const stale1 = ready(pendingHost.host);
    await settle();
    const newer = ready(pendingHost.host);
    await newer;
    const rendersAtNewer = spy.renders.length;
    const eventsAtNewer = spy.eventLogs.length;
    const errorsAtNewer = spy.errors.length;
    const clearsAtNewer = spy.clearCalls;

    staleResolve.resolve(store.get(EVENT_LOG_STORAGE_KEY));
    await stale1;
    expect(spy.renders).toHaveLength(rendersAtNewer);
    expect(spy.eventLogs).toHaveLength(eventsAtNewer);
    expect(spy.errors).toHaveLength(errorsAtNewer);
    expect(spy.clearCalls).toBe(clearsAtNewer);

    const staleReject = deferred<JsonValue | undefined>();
    pendingHost.nextGet(() => staleReject.promise, EVENT_LOG_STORAGE_KEY);
    const stale2 = ready(pendingHost.host);
    await settle();
    await ready(pendingHost.host);
    const rendersBeforeStaleReject = spy.renders.length;
    const eventsBeforeStaleReject = spy.eventLogs.length;
    const errorsBeforeStaleReject = spy.errors.length;
    const clearsBeforeStaleReject = spy.clearCalls;

    staleReject.reject(new Error('stale event failure'));
    await stale2;
    expect(spy.renders).toHaveLength(rendersBeforeStaleReject);
    expect(spy.eventLogs).toHaveLength(eventsBeforeStaleReject);
    expect(spy.errors).toHaveLength(errorsBeforeStaleReject);
    expect(spy.clearCalls).toBe(clearsBeforeStaleReject);

    // 3. Stale loadEvents resolve and reject superseded by a concurrent logged command finishing first
    for (const outcome of ['resolve', 'reject'] as const) {
      const cmdStaleGate = deferred<JsonValue | undefined>();
      pendingHost.nextGet(() => cmdStaleGate.promise, EVENT_LOG_STORAGE_KEY);
      const staleCmdReady = ready(pendingHost.host);
      await settle();

      await spy.handlers().onCreateCard('todo', `Concurrent-${outcome}`);
      const logsAfterCmd = spy.eventLogs.length;
      const rendersAfterCmd = spy.renders.length;
      const errorsAfterCmd = spy.errors.length;
      const clearsAfterCmd = spy.clearCalls;

      if (outcome === 'resolve') {
        cmdStaleGate.resolve(store.get(EVENT_LOG_STORAGE_KEY));
      } else {
        cmdStaleGate.reject(new Error('late loadEvents boom'));
      }
      await staleCmdReady;
      expect(spy.eventLogs).toHaveLength(logsAfterCmd);
      expect(spy.renders).toHaveLength(rendersAfterCmd);
      expect(spy.errors).toHaveLength(errorsAfterCmd);
      expect(spy.clearCalls).toBe(clearsAfterCmd);
    }

    // 4. Active loadEvents Error shows message and Retry reloads both keys; non-Error calls clear()
    const corruptHost = fakeHost(
      new Map<string, JsonValue>([
        [BOARD_STORAGE_KEY, serializeBoardState(boardOf(seedCard('a', 'todo')))],
        [EVENT_LOG_STORAGE_KEY, { events: null } as unknown as JsonValue],
      ]),
    );
    const errSpy = rendererSpy();
    const errReady = createBoardReady(errSpy.renderer, { ...counterDeps(), nowIso: () => CMD_ISO });
    await errReady(corruptHost.host);
    expect(errSpy.errors).toEqual(['Invalid event log in storage']);
    expect(errSpy.renders).toHaveLength(0);
    expect(errSpy.eventLogs).toHaveLength(0);

    seedEvents(corruptHost.store, seeded);
    const keysBeforeRetry = corruptHost.getKeys.length;
    errSpy.retries[0]?.();
    await settle();
    expect(corruptHost.getKeys.slice(keysBeforeRetry)).toEqual([
      BOARD_STORAGE_KEY,
      EVENT_LOG_STORAGE_KEY,
    ]);
    expect(errSpy.eventLogs).toEqual([seeded]);
    expect(errSpy.renders).toHaveLength(1);

    corruptHost.nextGet(() => Promise.reject('non-error'), EVENT_LOG_STORAGE_KEY);
    await errReady(corruptHost.host);
    expect(errSpy.clearCalls).toBe(1);
    expect(errSpy.renders).toHaveLength(1);
  });

  test('onSetUserLabel calls nowIso(), loadBoard error avoids clock, unlogged/failing commands skip setEvents, superseded host leaves hostB intact, and oversize log blocks all 9 logged commands', async () => {
    let nowCalls = 0;
    const fake = fakeHost(
      new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardOf(seedCard('a', 'todo')))]]),
    );
    const spy = rendererSpy();
    const ready = createBoardReady(spy.renderer, {
      newId: () => 'new-1',
      nowIso: () => {
        nowCalls += 1;
        return CMD_ISO;
      },
    });
    await ready(fake.host);

    await spy.handlers().onSetUserLabel('Ann');
    expect(nowCalls).toBe(1);
    expect(spy.eventLogs.at(-1)).toEqual(eventsOf(fake));

    // Unlogged setBoardFilters and no-op assignee never call setEvents
    const logsBeforeUnlogged = spy.eventLogs.length;
    await spy.handlers().onSetBoardFilters({ showArchived: true });
    await spy.handlers().onClearCardAssignee('a');
    await spy.handlers().onSetCardAssignee('a', 'p1');
    const logsAfterAssign = spy.eventLogs.length;
    await spy.handlers().onSetCardAssignee('a', 'p1');
    expect(spy.eventLogs).toHaveLength(logsBeforeUnlogged + 1);
    expect(spy.eventLogs).toHaveLength(logsAfterAssign);

    // Failing paths (read, domain, events write error, board write error, rollback error) never call setEvents
    const nowBeforeReadFail = nowCalls;
    fake.nextGet(() => Promise.reject(new Error('read down')), BOARD_STORAGE_KEY);
    await expect(spy.handlers().onSetUserLabel('Bob')).rejects.toThrow('read down');
    expect(nowCalls).toBe(nowBeforeReadFail);
    await expect(spy.handlers().onSetUserLabel('   ')).rejects.toThrow('User label is required');
    fake.nextSet(() => Promise.reject(new Error('evt down')), EVENT_LOG_STORAGE_KEY);
    await expect(spy.handlers().onAddComment('a', 'Hi')).rejects.toThrow('evt down');
    expect(spy.eventLogs).toHaveLength(logsAfterAssign);

    // Superseded host A resolves outcome.board, skips B's renderer.setEvents, and leaves pending ready(hostB) valid
    const hostA = fakeHost(new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardOf(seedCard('a', 'todo')))]]));
    const hostB = fakeHost(new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardOf(seedCard('b', 'todo')))]]));
    const switchSpy = rendererSpy();
    const switchReady = createBoardReady(switchSpy.renderer, { ...counterDeps(), nowIso: () => CMD_ISO });
    await switchReady(hostA.host);

    const writeGateA = deferred<void>();
    hostA.nextSet(() => writeGateA.promise, BOARD_STORAGE_KEY);
    const cmdOnA = switchSpy.handlers().onCreateCard('todo', 'FromA');
    await settle();

    const gateB = deferred<JsonValue | undefined>();
    hostB.nextGet(() => gateB.promise, BOARD_STORAGE_KEY);
    const readyOnB = switchReady(hostB.host);
    const logsBeforeResolveA = switchSpy.eventLogs.length;

    writeGateA.resolve();
    const resA = await cmdOnA;
    expect(resA.tasks.some((t) => t.title === 'FromA')).toBe(true);
    expect(switchSpy.eventLogs).toHaveLength(logsBeforeResolveA);

    gateB.resolve(hostB.store.get(BOARD_STORAGE_KEY));
    await readyOnB;
    expect(switchSpy.renders.at(-1)?.tasks[0]?.id).toBe('b');

    // Deterministic oversize event log (1 byte under GUEST_STORAGE_VALUE_BYTES via exact padding on last card.created timestamp)
    const sampleEvent: BoardEvent = { kind: 'card.created', cardId: 'e000', columnId: 'todo', timestamp: CMD_ISO };
    const fillerEvents: BoardEvent[] = [];
    for (let i = 0; i < 400; i += 1) {
      fillerEvents.push({ ...sampleEvent, cardId: `e${String(i).padStart(3, '0')}` });
    }
    const byteLengthOf = (list: readonly BoardEvent[]) =>
      new TextEncoder().encode(JSON.stringify(serializeEventLog(list))).length;
    while (byteLengthOf(fillerEvents) > GUEST_STORAGE_VALUE_BYTES - 200) {
      fillerEvents.pop();
    }
    const oneCharPadBytes = byteLengthOf([
      ...fillerEvents,
      { kind: 'card.created', cardId: 'pad', columnId: 'todo', timestamp: 't' },
    ]);
    const padLength = 1 + (GUEST_STORAGE_VALUE_BYTES - 1 - oneCharPadBytes);
    fillerEvents.push({
      kind: 'card.created',
      cardId: 'pad',
      columnId: 'todo',
      timestamp: 't'.repeat(padLength),
    });
    expect(byteLengthOf(fillerEvents)).toBe(GUEST_STORAGE_VALUE_BYTES - 1);

    const overStore = new Map<string, JsonValue>([
      [
        BOARD_STORAGE_KEY,
        serializeBoardState(
          boardWithLabel(
            'Ann',
            seedCard('a', 'todo', 'A', undefined, 'p1', ['p']),
            seedCard('p', 'todo', 'P'),
            seedCard('q', 'todo', 'Q'),
          ),
        ),
      ],
    ]);
    seedEvents(overStore, fillerEvents);
    const overHost = fakeHost(overStore);
    const overSpy = rendererSpy();
    const overReady = createBoardReady(overSpy.renderer, { ...counterDeps(), nowIso: () => CMD_ISO });
    await overReady(overHost.host);

    const lateLoad = deferred<JsonValue | undefined>();
    overHost.nextGet(() => lateLoad.promise, BOARD_STORAGE_KEY);
    const pendingReady = overReady(overHost.host);

    const oversizeCalls: Array<() => Promise<unknown>> = [
      () => overSpy.handlers().onCreateCard('todo', 'Short'),
      () => overSpy.handlers().onUpdateCard('a', { title: 'A2', description: '', priorityText: '' }),
      () => overSpy.handlers().onMoveCard('q', 'ready'),
      () => overSpy.handlers().onAddComment('a', 'Short'),
      () => overSpy.handlers().onSetUserLabel('Bob'),
      () => overSpy.handlers().onSetCardAssignee('q', 'p1'),
      () => overSpy.handlers().onClearCardAssignee('a'),
      () => overSpy.handlers().onLinkCardParent('q', 'p'),
      () => overSpy.handlers().onUnlinkCardParent('a', 'p'),
    ];
    for (const runCall of oversizeCalls) {
      await expect(runCall()).rejects.toThrow(/^Event log is too large for host storage: \d+ bytes, limit 65536$/);
    }
    expect(overHost.setCalls).toBe(0);
    expect(overSpy.eventLogs).toHaveLength(1);

    // Failed oversize commands neither stalled tail nor invalidated pendingReady
    lateLoad.resolve(overStore.get(BOARD_STORAGE_KEY));
    await pendingReady;
    expect(overSpy.renders).toHaveLength(2);

    // Unlogged setBoardFilters succeeds and reload paints updated filters cleanly
    const filtered = await overSpy.handlers().onSetBoardFilters({ showArchived: true });
    expect(filtered.filters).toEqual({ showArchived: true });
    expect(overHost.setCalls).toBe(1);
    await overReady(overHost.host);
    expect(overSpy.renders.at(-1)?.filters).toEqual({ showArchived: true });
  });

  test('saveBoard rollback recovers cleanly via commands and full src/**/*.ts storage.delete / boardReady.ts purity holds', async () => {
    const fake = fakeHost(
      new Map([[BOARD_STORAGE_KEY, serializeBoardState(boardWithLabel('Ann', seedCard('a', 'todo')))]]),
    );
    const spy = rendererSpy();
    await createBoardReady(spy.renderer, { ...counterDeps(), nowIso: () => CMD_ISO })(fake.host);
    const logsBefore = spy.eventLogs.length;

    fake.nextSet(() => Promise.reject(new Error('board fail')), BOARD_STORAGE_KEY);
    await expect(spy.handlers().onAddComment('a', 'Hi')).rejects.toThrow('board fail');
    expect(fake.store.has(EVENT_LOG_STORAGE_KEY)).toBe(false);
    expect(fake.deletes).toEqual([EVENT_LOG_STORAGE_KEY]);
    expect(spy.eventLogs).toHaveLength(logsBefore);

    // Rollback failure reports composite message cleanly through command
    fake.nextSet(() => Promise.reject(new Error('board fail 2')), BOARD_STORAGE_KEY);
    fake.nextDelete(() => Promise.reject(new Error('del fail 2')), EVENT_LOG_STORAGE_KEY);
    await expect(spy.handlers().onAddComment('a', 'Hi')).rejects.toThrow(
      'Board write failed: board fail 2; event log rollback failed: del fail 2',
    );
    expect(spy.eventLogs).toHaveLength(logsBefore);

    const readySrc = readFileSync('src/ui/boardReady.ts', 'utf8');
    expect(readySrc.split('saveBoard(').length - 1).toBe(1);
    expect(readySrc).not.toContain('randomUUID');
    expect(readySrc).not.toContain('toISOString');
    expect(readySrc).toContain("throw new Error('Host is not ready')");
    expect(readySrc).toMatch(/from ['"]\.\.\/host\/projects\.ts['"]/);

    const repoSrc = readFileSync('src/store/boardRepository.ts', 'utf8');
    expect(repoSrc.split('storage.delete').length - 1).toBe(1);
    for await (const path of new Bun.Glob('src/**/*.ts').scan()) {
      const normalized = path.replaceAll('\\', '/');
      if (normalized === 'src/store/boardRepository.ts') {
        continue;
      }
      expect(readFileSync(path, 'utf8')).not.toMatch(/\bstorage\.delete\b/);
    }
  });
});
```

- [ ] **Step 2: Run command tests (expect red)**

Run: `bun test tests/boardPersistenceCommand.test.ts` and record failures. Tick `4.1b` in `tasks.md`.

### Task 4.1c: Add `SurfaceRenderer.setEvents` DOM non-mutation test to `tests/boardPersistenceCommand.test.ts` BEFORE `4.2` (red)

**Files:**
- Modify: `tests/boardPersistenceCommand.test.ts`

- [ ] **Step 1: Append `SurfaceRenderer.setEvents` DOM non-mutation test to `tests/boardPersistenceCommand.test.ts`**

```ts
describe('SurfaceRenderer.setEvents DOM non-mutation', () => {
  test('triggers zero MutationObserver DOM mutations and throws no error (cache isolation/preservation tested in panel UI suite)', () => {
    installDom();
    const root = document.createElement('div');
    root.id = 'root';
    document.body.append(root);
    const renderer = new SurfaceRenderer(root);
    const board = boardOf(seedCard('a', 'todo'));
    renderer.renderBoard(board, UNUSED_HANDLERS);

    const htmlBefore = root.innerHTML;
    const firstBefore = root.firstElementChild;
    const observer = new window.MutationObserver(() => undefined);
    observer.observe(root, { childList: true, subtree: true, characterData: true, attributes: true });

    renderer.setEvents([
      { kind: 'card.created', cardId: 'a', columnId: 'todo', timestamp: CMD_ISO },
    ]);
    const records = observer.takeRecords();
    observer.disconnect();
    expect(records).toHaveLength(0);
    expect(root.innerHTML).toBe(htmlBefore);
    expect(root.firstElementChild).toBe(firstBefore);
    root.remove();
  });
});
```

- [ ] **Step 2: Run `bun test tests/boardPersistenceCommand.test.ts` (expect red)**

Observe `renderer.setEvents is not a function` red failure. Tick `4.1c` in `tasks.md`.

### Task 4.2: Implement `SurfaceRenderer.setEvents` and `boardReady.ts` two-key loading & command wiring (green)

**Files:**
- Modify: `src/ui/surfaceRenderer.ts`
- Modify: `src/ui/boardReady.ts`

- [ ] **Step 1: Add `private events` and `setEvents` on `SurfaceRenderer` in `src/ui/surfaceRenderer.ts`**

Import `type BoardEvent` from `'../domain/index.ts'`. Add module-private helper:
```ts
function cloneEvents(events: readonly BoardEvent[]): BoardEvent[] {
  return events.map((event) =>
    event.kind === 'card.updated' && event.changedFields !== undefined
      ? { ...event, changedFields: [...event.changedFields] }
      : { ...event },
  );
}
```
On `SurfaceRenderer`:
```ts
  private events: readonly BoardEvent[] = [];
```
Add method right next to `setProjects`:
```ts
  setEvents(events: readonly BoardEvent[]): void {
    this.events = cloneEvents(events);
  }
```

- [ ] **Step 2: Update `src/ui/boardReady.ts`**

Reduce the `../domain/index.ts` imports in `src/ui/boardReady.ts` to ONLY `applyBoardCommand`, `type BoardCommand`, and `type BoardState` (deleting the ten obsolete `addComment`, `clearCardAssignee`, `createCard`, `linkCardParent`, `moveCard`, `setBoardFilters`, `setCardAssignee`, `setUserLabel`, `unlinkCardParent`, `updateCard` imports so `noUnusedLocals` / Biome pass), and import `BOARD_STORAGE_KEY`, `createHostBoardRepository`, `EVENT_LOG_STORAGE_KEY` from `'../store/index.ts'`. Replace `applyAndSave`, `handlers`, and `ready`:
```ts
  function applyAndSave(toCommand: () => BoardCommand): Promise<BoardState> {
    const run = tail.then(async () => {
      const host = latestHost;
      if (host === undefined) {
        throw new Error('Host is not ready');
      }
      const repository = createHostBoardRepository(host.storage);
      const board = await repository.loadBoard(BOARD_STORAGE_KEY);
      const outcome = applyBoardCommand(board, toCommand());
      const nextEvents = await repository.saveBoard(
        BOARD_STORAGE_KEY,
        outcome.board,
        outcome.events.length === 0
          ? undefined
          : { eventsKey: EVENT_LOG_STORAGE_KEY, appendedEvents: outcome.events },
      );
      if (host === latestHost) {
        current += 1;
        if (nextEvents !== undefined) {
          renderer.setEvents(nextEvents);
        }
      }
      return outcome.board;
    });
    tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  const handlers: BoardHandlers = {
    onCreateCard: (columnId, title) =>
      applyAndSave(() => ({
        type: 'createCard',
        input: { id: deps.newId(), title, columnId, nowIso: deps.nowIso() },
      })),
    onUpdateCard: (cardId, input) =>
      applyAndSave(() => ({
        type: 'updateCard',
        input: {
          id: cardId,
          title: input.title,
          description: input.description,
          priorityText: input.priorityText,
          nowIso: deps.nowIso(),
        },
      })),
    onMoveCard: (cardId, columnId) =>
      applyAndSave(() => ({
        type: 'moveCard',
        input: { id: cardId, columnId, nowIso: deps.nowIso() },
      })),
    onAddComment: (cardId, text) =>
      applyAndSave(() => ({
        type: 'addComment',
        input: { id: cardId, text, nowIso: deps.nowIso() },
      })),
    onSetUserLabel: (label) =>
      applyAndSave(() => ({
        type: 'setUserLabel',
        input: { label, nowIso: deps.nowIso() },
      })),
    onSetCardAssignee: (cardId, projectId) =>
      applyAndSave(() => ({
        type: 'setCardAssignee',
        input: { id: cardId, projectId, nowIso: deps.nowIso() },
      })),
    onClearCardAssignee: (cardId) =>
      applyAndSave(() => ({
        type: 'clearCardAssignee',
        input: { id: cardId, nowIso: deps.nowIso() },
      })),
    onLinkCardParent: (childId, parentId) =>
      applyAndSave(() => ({
        type: 'linkCardParent',
        input: { childId, parentId, nowIso: deps.nowIso() },
      })),
    onUnlinkCardParent: (childId, parentId) =>
      applyAndSave(() => ({
        type: 'unlinkCardParent',
        input: { childId, parentId, nowIso: deps.nowIso() },
      })),
    onSetBoardFilters: (input) =>
      applyAndSave(() => ({
        type: 'setBoardFilters',
        input,
      })),
    onOpenUrl: async (url) => {
      const host = latestHost;
      if (host === undefined) {
        throw new Error('Host is not ready');
      }
      await host.openUrl(url);
    },
  };

  async function ready(host: HostClient): Promise<void> {
    latestHost = host;
    stopProjects?.();
    stopProjects = undefined;
    stopProjects = subscribeHostProjects(host, (projects) => renderer.setProjects(projects));
    const token = ++current;
    try {
      const repository = createHostBoardRepository(host.storage);
      const state = await repository.loadBoard(BOARD_STORAGE_KEY);
      if (token !== current) {
        return;
      }
      const events = await repository.loadEvents(EVENT_LOG_STORAGE_KEY);
      if (token !== current) {
        return;
      }
      renderer.setEvents(events);
      renderer.renderBoard(state, handlers);
    } catch (reason) {
      if (token !== current) {
        return;
      }
      if (reason instanceof Error) {
        renderer.renderError(reason.message, () => {
          void ready(host);
        });
        return;
      }
      renderer.clear();
    }
  }
```

- [ ] **Step 3: Verify green + full suite + typecheck + lint**

1. `bun test tests/boardPersistenceCommand.test.ts` (0 failures)
2. `bun test` (0 failures across all updated suites in `4.1a`)
3. `bun run typecheck` (exit 0)
4. `bun run lint` (exit 0)
5. Tick `4.2` in `tasks.md`.

---

## Group 5: Event Timeline Styles & Purity Pre-Checks

### Task 5.1: Create `tests/boardPersistenceStyles.test.ts` (CSS red)

**Files:**
- Create: `tests/boardPersistenceStyles.test.ts`

- [ ] **Step 1: Write `tests/boardPersistenceStyles.test.ts`**

```ts
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { declarationsOf } from './support/panel.ts';

describe('card event timeline CSS rules and existing module purity', () => {
  test('panel/style.css defines .card-event* rules with CSS variables and no px or custom-property definitions', () => {
    const css = readFileSync('panel/style.css', 'utf8');
    expect(declarationsOf(css, '#root')).toContain('padding: 12px');

    const selectors = [
      '.card-events',
      '.card-events-title',
      '.card-event-list',
      '.card-event',
      '.card-event-summary',
      '.card-event-time',
      '.card-event-empty',
    ];
    for (const sel of selectors) {
      const decls = declarationsOf(css, sel);
      expect(decls.length).toBeGreaterThan(0);
      expect(decls).not.toMatch(/(^|[;{\s])--[\w-]+\s*:/);
      expect(decls).not.toMatch(/\b\d+(?:\.\d+)?px\b/);
    }
    for (const sel of ['.card-events', '.card-event-list', '.card-event']) {
      const decls = declarationsOf(css, sel);
      expect(decls).toMatch(/display:\s*flex/);
      expect(decls).toMatch(/flex-direction:\s*column/);
      expect(decls).toMatch(/gap:\s*var\(--board-gap\)/);
    }
    const titleDecls = declarationsOf(css, '.card-events-title');
    expect(titleDecls).toMatch(/font-size:\s*0\.8125rem/);
    expect(titleDecls).toMatch(/font-weight:\s*600/);

    const itemDecls = declarationsOf(css, '.card-event');
    expect(itemDecls).toMatch(/padding-block-end:\s*0\.5rem/);
    expect(itemDecls).toMatch(/border-block-end:\s*thin solid var\(--oc-border\)/);

    for (const sel of ['.card-event-time', '.card-event-empty']) {
      const decls = declarationsOf(css, sel);
      expect(decls).toMatch(/color:\s*var\(--oc-muted\)/);
      expect(decls).toMatch(/font-size:\s*0\.75rem/);
    }
    for (const sel of [
      '.card-events',
      '.card-event',
      '.card-event-summary',
      '.card-event-time',
      '.card-event-empty',
    ]) {
      const decls = declarationsOf(css, sel);
      expect(decls).toMatch(/(^|[;\s])min-width:\s*0;/);
      expect(decls).toMatch(/(^|[;\s])overflow-wrap:\s*anywhere;/);
    }
  });

  // Characterization checks (green on arrival; CSS tests above provide the red gate)
  test('existing surface modules stay free of forbidden tokens and storage.delete', () => {
    const renderer = readFileSync('src/ui/surfaceRenderer.ts', 'utf8');
    for (const forbidden of [/blocked|done|archived/, /\.get\(/, /\.set\(/, /\.delete\(/, /saveBoard/, /scrollIntoView/]) {
      expect(renderer).not.toMatch(forbidden);
    }
    expect(readFileSync('src/store/boardRepository.ts', 'utf8')).toContain('storage.delete');
    for (const path of ['src/ui/boardReady.ts', 'src/panel.ts', 'src/page.ts']) {
      expect(readFileSync(path, 'utf8')).not.toContain('storage.delete');
    }
  });
});
```

- [ ] **Step 2: Run style tests (expect CSS red)**

Run: `bun test tests/boardPersistenceStyles.test.ts` and observe CSS failures. Tick `5.1` in `tasks.md`.

### Task 5.2: Append `.card-event*` rules to `panel/style.css` (green)

**Files:**
- Modify: `panel/style.css`

- [ ] **Step 1: Append CSS rules to `panel/style.css` (zero comments before added selectors)**

```css
.card-events,
.card-event-list,
.card-event {
  display: flex;
  flex-direction: column;
  gap: var(--board-gap);
}

.card-events-title {
  font-size: 0.8125rem;
  font-weight: 600;
}

.card-event {
  padding-block-end: 0.5rem;
  border-block-end: thin solid var(--oc-border);
}

.card-event-time,
.card-event-empty {
  color: var(--oc-muted);
  font-size: 0.75rem;
}

.card-events,
.card-event,
.card-event-summary,
.card-event-time,
.card-event-empty {
  min-width: 0;
  overflow-wrap: anywhere;
}
```

- [ ] **Step 2: Verify green + full suite + typecheck + lint**

1. `bun test tests/boardPersistenceStyles.test.ts` (0 failures)
2. `bun test` (0 failures)
3. `bun run typecheck` (exit 0)
4. `bun run lint` (exit 0)
5. Tick `5.2` in `tasks.md`.

---

## Group 6: Card Event Timeline UI & Shared Time Formatter

### Task 6.0: Update existing UI suites for trailing view-mode `section.card-events` (red)

**Files:**
- Modify: `tests/commentPanel.test.ts`
- Modify: `tests/assigneePanel.test.ts`
- Modify: `tests/createCard.test.ts`

- [ ] **Step 1: Update `tests/commentPanel.test.ts` & `tests/assigneePanel.test.ts` child arrays**

In both files, add `'card-events'` right after `'card-comments'` in the view-mode `section.card-detail` children assertion.

- [ ] **Step 2: Update `tests/createCard.test.ts` (`mounts only the allowed controls`)**

Import `eventsSection` from `'./support/panel.ts'`. In view mode right after `expect(inside('section.card-comments')).toEqual(['Save name']);`:
```ts
    expect(eventsSection(root)).not.toBeNull();
    expect(inside('section.card-events')).toEqual([]);
    expect(
      root.querySelectorAll(
        'section.card-events input, section.card-events select, section.card-events [role="menu"]',
      ),
    ).toHaveLength(0);
```
In edit mode right after `expect(commentSection(root)).toBeNull();`:
```ts
    expect(eventsSection(root)).toBeNull();
```
(All seven total button counts `27, 28, 28, 29, 29, 28` and linked `28` remain unchanged.)

- [ ] **Step 3: Run updated UI tests (expect red)**

Run `bun test tests/commentPanel.test.ts tests/assigneePanel.test.ts tests/createCard.test.ts` and observe failures for missing `'card-events'`. Tick `6.0` in `tasks.md`.

### Task 6.1a: Create `tests/boardPersistenceSource.test.ts` and `tests/boardPersistencePanel.test.ts` (red)

**Files:**
- Create: `tests/boardPersistenceSource.test.ts`
- Create: `tests/boardPersistencePanel.test.ts`

- [ ] **Step 1: Write `tests/boardPersistenceSource.test.ts`**

```ts
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

describe('board persistence source purity and manifest invariants', () => {
  test('src/ui/cardEvents.ts and src/ui/formatTime.ts stay decoupled and pure', () => {
    const forbidden = [
      /surfaceRenderer/,
      /host\/index/,
      /blocked|done|archived/,
      /\.get\(/,
      /\.set\(/,
      /\.delete\(/,
      /saveBoard/,
      /focus\(/,
      /scrollIntoView/,
      /startSession/,
      /openSession/,
      /listProjects/,
      /listWorktrees/,
      /listSessions/,
    ];
    for (const file of ['src/ui/cardEvents.ts', 'src/ui/formatTime.ts']) {
      const src = readFileSync(file, 'utf8');
      for (const pattern of forbidden) {
        expect(src).not.toMatch(pattern);
      }
    }
  });

  // Characterization checks (green on arrival; missing cardEvents.ts/formatTime.ts provide the red gate)
  test('src/ui/surfaceRenderer.ts retains two focus( calls and package.json capabilities stay ["sessions"]', () => {
    const renderer = readFileSync('src/ui/surfaceRenderer.ts', 'utf8');
    expect(renderer.split('focus(').length - 1).toBe(2);
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
      openchamber: { contributes: { capabilities: string[] } };
    };
    expect(pkg.openchamber.contributes.capabilities).toEqual(['sessions']);
  });
});
```

- [ ] **Step 2: Write `tests/boardPersistencePanel.test.ts`**

```ts
import { beforeAll, describe, expect, spyOn, test } from 'bun:test';
import type { JsonValue } from '@openchamber/sdk';
import type { BoardEvent } from '../src/domain/index.ts';
import { BOARD_STORAGE_KEY, EVENT_LOG_STORAGE_KEY, serializeBoardState } from '../src/store/index.ts';
import { createBoardReady } from '../src/ui/boardReady.ts';
import { formatDisplayTime } from '../src/ui/formatTime.ts';
import { SurfaceRenderer } from '../src/ui/surfaceRenderer.ts';
import { installDom, rootWithId, settle, UNUSED_HANDLERS } from './support/dom.ts';
import {
  boardOf,
  boardWithLabel,
  counterDeps,
  deferred,
  eventsOf,
  fakeHost,
  seedCard,
  seedEvents,
} from './support/host.ts';
import {
  assigneeButton,
  cardNode,
  commentButton,
  commentField,
  eventItems,
  eventsEmptyText,
  eventsSection,
  eventsTitleText,
  eventSummaries,
  eventTimes,
  mountBoard,
  movePrompt,
  panel,
  panelButton,
  panelField,
  pickAddParent,
  pickAssignee,
  removeParentButton,
  setField,
  showArchivedSwitch,
} from './support/panel.ts';

beforeAll(installDom);

const ISO_1 = '2026-12-04T09:15:00.000Z';

describe('formatDisplayTime parity', () => {
  test('formats valid ISO via Intl medium/short, keeps invalid strings verbatim, and matches comment/event time elements', () => {
    const expected = new Date(ISO_1).toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    expect(formatDisplayTime(ISO_1)).toBe(expected);
    expect(formatDisplayTime('T1')).toBe('T1');

    const root = rootWithId();
    const renderer = new SurfaceRenderer(root);
    renderer.setEvents([
      { kind: 'card.created', cardId: 'a', columnId: 'todo', timestamp: ISO_1 },
      { kind: 'card.moved', cardId: 'a', fromColumnId: 'todo', toColumnId: 'ready', timestamp: 'T1' },
    ]);
    renderer.renderBoard(
      boardOf(
        seedCard('a', 'ready', 'A', [
          { author: 'Ann', authorKind: 'human', text: 'first', createdAtIso: ISO_1 },
          { author: 'Ann', authorKind: 'human', text: 'second', createdAtIso: 'T1' },
        ]),
      ),
      UNUSED_HANDLERS,
    );
    cardNode(root, 'a').click();

    const commentTimes = [...root.querySelectorAll<HTMLTimeElement>('time.card-comment-time')];
    const evTimes = eventTimes(root);
    expect(commentTimes.map((t) => t.textContent)).toEqual([expected, 'T1']);
    expect(evTimes.map((t) => t.textContent)).toEqual(['T1', expected]);
    expect(evTimes[0]?.getAttribute('datetime')).toBe('T1');
    expect(evTimes[0]?.title).toBe('T1');
    expect(evTimes[1]?.getAttribute('datetime')).toBe(ISO_1);
    expect(evTimes[1]?.title).toBe(ISO_1);
  });
});

describe('card event timeline DOM, summaries, ordering, cache recovery, and multi-surface persistence', () => {
  test('renders empty state, view-only placement, zero controls, plain-text safety, defensive clone, clear/renderError preservation, and all 8 CardEvent variants without timestamp sort', () => {
    const root = rootWithId();
    const renderer = new SurfaceRenderer(root);
    const parent = seedCard('p', 'todo', 'Parent Card');
    const cardA = seedCard('a', 'todo', 'Card A');
    const cardB = seedCard('b', 'todo', 'Card B');
    renderer.renderBoard(boardOf(parent, cardA, cardB), UNUSED_HANDLERS);
    cardNode(root, 'a').click();

    expect(eventsSection(root)).not.toBeNull();
    expect(eventsTitleText(root)).toBe('Events 0');
    expect(eventsEmptyText(root)).toBe('No events yet');
    expect(eventsSection(root)?.querySelectorAll('button, input, select, [role="menu"]')).toHaveLength(0);

    panelButton(root, 'Edit').click();
    expect(eventsSection(root)).toBeNull();
    panelButton(root, 'Cancel').click();

    // Defensive clone + clear()/renderError() preservation + out-of-order timestamps + orphaned ids + unsafe text
    const mutableFields: Array<'title' | 'description' | 'priority'> = ['title', 'priority'];
    const events: BoardEvent[] = [
      { kind: 'board.user_label_set', userLabel: 'Ann', timestamp: '2026-12-04T12:00:00.000Z' },
      { kind: 'card.created', cardId: 'b', columnId: 'todo', timestamp: '2026-12-04T11:00:00.000Z' },
      { kind: 'card.created', cardId: 'a', columnId: 'todo', timestamp: '2026-12-04T10:00:00.000Z' },
      { kind: 'card.updated', cardId: 'a', changedFields: mutableFields, timestamp: '2026-12-04T09:00:00.000Z' },
      { kind: 'card.updated', cardId: 'a', timestamp: '2026-12-04T08:00:00.000Z' },
      { kind: 'card.moved', cardId: 'a', fromColumnId: 'todo', toColumnId: 'ready', timestamp: '2026-12-04T07:00:00.000Z' },
      { kind: 'card.moved', cardId: 'a', fromColumnId: 'ready', toColumnId: 'todo', cascade: true, timestamp: '2026-12-04T06:00:00.000Z' },
      { kind: 'card.commented', cardId: 'a', author: '<script>Ann</script>', timestamp: '2026-12-04T05:00:00.000Z' },
      { kind: 'card.assigned', cardId: 'a', projectId: '<b>proj-1</b>', timestamp: '2026-12-04T04:00:00.000Z' },
      { kind: 'card.assigned', cardId: 'a', projectId: 'proj-2', previousProjectId: '<b>proj-1</b>', timestamp: '2026-12-04T03:00:00.000Z' },
      { kind: 'card.unassigned', cardId: 'a', previousProjectId: 'proj-2', timestamp: '2026-12-04T02:00:00.000Z' },
      { kind: 'card.linked', cardId: 'a', parentId: 'p', timestamp: '2026-12-04T01:00:00.000Z' },
      { kind: 'card.unlinked', cardId: 'a', parentId: 'p', timestamp: '2026-12-04T00:30:00.000Z' },
      { kind: 'card.unlinked', cardId: 'a', parentId: '<orphan>', timestamp: '2026-12-04T00:15:00.000Z' },
      { kind: 'card.linked', cardId: '<orphan-child>', parentId: 'p', timestamp: '2026-12-04T00:00:00.000Z' },
    ];
    renderer.setEvents(events);
    mutableFields.push('description');
    events.push({ kind: 'card.created', cardId: 'a', columnId: 'todo', timestamp: '2026-12-04T13:00:00.000Z' });
    renderer.clear();
    renderer.renderError('Err', () => undefined);
    renderer.renderBoard(boardOf(parent, cardA, cardB), UNUSED_HANDLERS);
    cardNode(root, 'a').click();

    expect(eventsTitleText(root)).toBe('Events 12');
    expect(eventSummaries(root)).toEqual([
      'Unlinked parent <orphan>',
      'Unlinked parent "Parent Card" (p)',
      'Linked parent "Parent Card" (p)',
      'Unassigned from proj-2',
      'Reassigned from <b>proj-1</b> to proj-2',
      'Assigned to <b>proj-1</b>',
      'Commented by <script>Ann</script>',
      'Auto-moved from Ready to To Do',
      'Moved from To Do to Ready',
      'Edited card',
      'Edited title, priority',
      'Created in To Do',
    ]);
    for (const item of eventItems(root)) {
      expect(item.querySelector('script, b')).toBeNull();
    }

    cardNode(root, 'p').click();
    expect(eventSummaries(root)).toEqual([
      'Linked child <orphan-child>',
      'Unlinked child "Card A" (a)',
      'Linked child "Card A" (a)',
    ]);
  });

  test('cached events survive loadEvents Error -> in-flight filter recovery, fresh renderer defaults to [], and Panel follows loads keeps/closes card-events cleanly', async () => {
    // 1. Fresh renderer after renderError without prior setEvents renders []
    const freshRoot = rootWithId();
    const freshRenderer = new SurfaceRenderer(freshRoot);
    freshRenderer.renderError('Initial event error', () => undefined);
    freshRenderer.renderBoard(boardOf(seedCard('a', 'todo')), UNUSED_HANDLERS);
    cardNode(freshRoot, 'a').click();
    expect(eventsTitleText(freshRoot)).toBe('Events 0');
    expect(eventsEmptyText(freshRoot)).toBe('No events yet');

    // 2. Previously cached events survive loadEvents Error when an in-flight UI filter resolves
    const store = new Map<string, JsonValue>([
      [BOARD_STORAGE_KEY, serializeBoardState(boardOf(seedCard('a', 'todo')))],
    ]);
    seedEvents(store, [{ kind: 'card.created', cardId: 'a', columnId: 'todo', timestamp: ISO_1 }]);
    const fake = fakeHost(store);
    const { root, ready } = await mountBoard(fake, { ...counterDeps(), nowIso: () => ISO_1 });

    const gate = deferred<void>();
    fake.nextSet(() => gate.promise, BOARD_STORAGE_KEY);
    showArchivedSwitch(root).click();
    await settle();

    store.set(EVENT_LOG_STORAGE_KEY, { events: null } as unknown as JsonValue);
    await ready(fake.host);
    expect(root.querySelector('.board-columns')).toBeNull();

    gate.resolve();
    await settle();
    cardNode(root, 'a').click();
    expect(eventsTitleText(root)).toBe('Events 1');
    expect(eventSummaries(root)).toEqual(['Created in To Do']);

    // 3. Panel follows loads: reload keeps detail open and refreshes events; loadEvents Error/non-Error closes panel without reopening later
    seedEvents(store, [
      { kind: 'card.created', cardId: 'a', columnId: 'todo', timestamp: ISO_1 },
      { kind: 'card.commented', cardId: 'a', author: 'Ann', timestamp: ISO_1 },
    ]);
    store.set(BOARD_STORAGE_KEY, serializeBoardState(boardOf(seedCard('a', 'todo', 'Title 2'))));
    await ready(fake.host);
    expect(panel(root)?.getAttribute('data-card-id')).toBe('a');
    expect(eventsTitleText(root)).toBe('Events 2');

    store.set(EVENT_LOG_STORAGE_KEY, { events: null } as unknown as JsonValue);
    await ready(fake.host);
    expect(panel(root)).toBeNull();
    seedEvents(store, [{ kind: 'card.created', cardId: 'a', columnId: 'todo', timestamp: ISO_1 }]);
    await ready(fake.host);
    expect(panel(root)).toBeNull();

    fake.nextGet(() => Promise.reject('non-err'), EVENT_LOG_STORAGE_KEY);
    await ready(fake.host);
    expect(panel(root)).toBeNull();
  });

  test('both panel and page persist full lifecycle, keep section.card-events stable on setProjects, reload identically, and add zero focus/scroll calls', async () => {
    const store = new Map<string, JsonValue>([
      [
        BOARD_STORAGE_KEY,
        serializeBoardState(
          boardWithLabel(
            'Ann',
            seedCard('c', 'todo', 'Child', undefined, undefined, ['p']),
            seedCard('p', 'todo', 'Parent'),
          ),
        ),
      ],
    ]);
    const projects = [{ id: 'p1', name: 'App', directory: '/app' }];
    const panelHost = fakeHost(store, projects);
    const pageHost = fakeHost(store, projects);
    const panelRoot = rootWithId();
    const pageRoot = rootWithId();
    const panelRenderer = new SurfaceRenderer(panelRoot);
    const pageRenderer = new SurfaceRenderer(pageRoot);
    await createBoardReady(panelRenderer, { ...counterDeps(), nowIso: () => ISO_1 })(panelHost.host);
    await createBoardReady(pageRenderer, { ...counterDeps(), nowIso: () => ISO_1 })(pageHost.host);

    // 1. Create a new card via UI create form and verify card.created appears on card timeline
    panelRoot.querySelector<HTMLButtonElement>('section[data-column-id="todo"] .board-column-header button')?.click();
    const createInput = panelRoot.querySelector<HTMLInputElement>('.board-card-form input');
    if (createInput === null) {
      throw new Error('create form title input missing');
    }
    setField(createInput, 'Created Card');
    [...panelRoot.querySelectorAll<HTMLButtonElement>('.board-card-form button')]
      .find((node) => node.textContent === 'Create')
      ?.click();
    await settle();
    cardNode(panelRoot, 'id-1').click();
    expect(eventsTitleText(panelRoot)).toBe('Events 1');
    expect(eventSummaries(panelRoot)).toEqual(['Created in To Do']);

    // 2. Move parent p to Done -> cascades direct child c from To Do to Ready
    cardNode(panelRoot, 'p').click();
    panelButton(panelRoot, 'Move to Done').click();
    [...(movePrompt(panelRoot)?.querySelectorAll<HTMLButtonElement>('button') ?? [])]
      .find((node) => node.textContent === 'Move')
      ?.click();
    await settle();

    // 3. Edit, move, comment, change user label (hidden from timeline), assign, unassign, unlink, and re-link child c
    cardNode(panelRoot, 'c').click();

    panelButton(panelRoot, 'Edit').click();
    setField(panelField(panelRoot, 'Title'), 'Child Edited');
    panelButton(panelRoot, 'Save').click();
    await settle();

    panelButton(panelRoot, 'Move to Done').click();
    [...(movePrompt(panelRoot)?.querySelectorAll<HTMLButtonElement>('button') ?? [])]
      .find((node) => node.textContent === 'Move')
      ?.click();
    await settle();

    setField(commentField(panelRoot, 'Comment'), 'Note 1');
    commentButton(panelRoot, 'Send').click();
    await settle();

    const countBeforeLabel = eventsTitleText(panelRoot);
    commentButton(panelRoot, 'Change name').click();
    setField(commentField(panelRoot, 'Your name'), 'Bob');
    commentButton(panelRoot, 'Save name').click();
    await settle();
    expect(eventsTitleText(panelRoot)).toBe(countBeforeLabel);

    pickAssignee(panelRoot, 'p1');
    await settle();
    assigneeButton(panelRoot, 'Unassign').click();
    await settle();

    removeParentButton(panelRoot, 'p').click();
    await settle();
    pickAddParent(panelRoot, 'p');
    await settle();

    const focusSpy = spyOn(HTMLElement.prototype, 'focus');
    const scrollSpy = spyOn(Element.prototype, 'scrollIntoView');
    try {
      const focusBefore = focusSpy.mock.calls.length;
      const scrollBefore = scrollSpy.mock.calls.length;
      const sectionBeforeProjects = eventsSection(panelRoot);
      panelRenderer.setProjects({ status: 'ready', projects: [{ id: 'p2', name: 'Beta', directory: '/b' }] });
      expect(eventsSection(panelRoot)).toBe(sectionBeforeProjects);

      expect(eventSummaries(panelRoot)).toEqual([
        'Linked parent "Parent" (p)',
        'Unlinked parent "Parent" (p)',
        'Unassigned from p1',
        'Assigned to p1',
        'Commented by Ann',
        'Moved from Ready to Done',
        'Edited title',
        'Auto-moved from To Do to Ready',
      ]);
      expect(focusSpy.mock.calls.length).toBe(focusBefore);
      expect(scrollSpy.mock.calls.length).toBe(scrollBefore);
    } finally {
      focusSpy.mockRestore();
      scrollSpy.mockRestore();
    }

    // Reload page -> identical rendered timeline (and board.user_label_set persisted in store without showing in card timeline)
    await createBoardReady(pageRenderer, { ...counterDeps(), nowIso: () => ISO_1 })(pageHost.host);
    cardNode(pageRoot, 'c').click();
    expect(eventSummaries(pageRoot)).toEqual(eventSummaries(panelRoot));
    expect(eventsOf(pageHost).some((event) => event.kind === 'board.user_label_set' && event.userLabel === 'Bob')).toBe(
      true,
    );
  });
});
```

- [ ] **Step 3: Run new UI & source tests (expect red)**

Run: `bun test tests/boardPersistenceSource.test.ts tests/boardPersistencePanel.test.ts` and observe failures. Tick `6.1a` in `tasks.md`.

### Task 6.1b: Implement `src/ui/formatTime.ts`, `src/ui/cardEvents.ts`, and `src/ui/surfaceRenderer.ts` wiring (green)

**Files:**
- Create: `src/ui/formatTime.ts`
- Create: `src/ui/cardEvents.ts`
- Modify: `src/ui/surfaceRenderer.ts`

- [ ] **Step 1: Create `src/ui/formatTime.ts` (zero forbidden tokens)**

```ts
export function formatDisplayTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}
```

- [ ] **Step 2: Create `src/ui/cardEvents.ts` (zero forbidden tokens; uses `board.tasks.find(...)`, never `Map.get(`)**

```ts
import {
  type BoardEvent,
  type BoardState,
  type CardEvent,
  columnTitle,
  eventsForCard,
  type TaskCard,
} from '../domain/index.ts';
import { formatDisplayTime } from './formatTime.ts';

const EVENTS_TITLE_PREFIX = 'Events ';
const EMPTY_EVENTS_TEXT = 'No events yet';
const CREATED_IN_PREFIX = 'Created in ';
const EDITED_CARD_TEXT = 'Edited card';
const EDITED_PREFIX = 'Edited ';
const AUTO_MOVED_FROM_PREFIX = 'Auto-moved from ';
const MOVED_FROM_PREFIX = 'Moved from ';
const TO_CONNECTOR = ' to ';
const COMMENTED_BY_PREFIX = 'Commented by ';
const ASSIGNED_TO_PREFIX = 'Assigned to ';
const REASSIGNED_FROM_PREFIX = 'Reassigned from ';
const UNASSIGNED_FROM_PREFIX = 'Unassigned from ';
const LINKED_PARENT_PREFIX = 'Linked parent ';
const LINKED_CHILD_PREFIX = 'Linked child ';
const UNLINKED_PARENT_PREFIX = 'Unlinked parent ';
const UNLINKED_CHILD_PREFIX = 'Unlinked child ';

function divWithClass(className: string, parent: HTMLElement): HTMLElement {
  const node = document.createElement('div');
  node.className = className;
  parent.append(node);
  return node;
}

function cardLabel(board: BoardState, cardId: string): string {
  const found = board.tasks.find((task) => task.id === cardId);
  return found === undefined ? cardId : `"${found.title}" (${cardId})`;
}

function formatEventSummary(board: BoardState, currentCardId: string, event: CardEvent): string {
  switch (event.kind) {
    case 'card.created':
      return `${CREATED_IN_PREFIX}${columnTitle(event.columnId)}`;
    case 'card.updated':
      return event.changedFields === undefined
        ? EDITED_CARD_TEXT
        : `${EDITED_PREFIX}${event.changedFields.join(', ')}`;
    case 'card.moved':
      return `${event.cascade === true ? AUTO_MOVED_FROM_PREFIX : MOVED_FROM_PREFIX}${columnTitle(event.fromColumnId)}${TO_CONNECTOR}${columnTitle(event.toColumnId)}`;
    case 'card.commented':
      return `${COMMENTED_BY_PREFIX}${event.author}`;
    case 'card.assigned':
      return event.previousProjectId === undefined
        ? `${ASSIGNED_TO_PREFIX}${event.projectId}`
        : `${REASSIGNED_FROM_PREFIX}${event.previousProjectId}${TO_CONNECTOR}${event.projectId}`;
    case 'card.unassigned':
      return `${UNASSIGNED_FROM_PREFIX}${event.previousProjectId}`;
    case 'card.linked':
      return event.cardId === currentCardId
        ? `${LINKED_PARENT_PREFIX}${cardLabel(board, event.parentId)}`
        : `${LINKED_CHILD_PREFIX}${cardLabel(board, event.cardId)}`;
    case 'card.unlinked':
      return event.cardId === currentCardId
        ? `${UNLINKED_PARENT_PREFIX}${cardLabel(board, event.parentId)}`
        : `${UNLINKED_CHILD_PREFIX}${cardLabel(board, event.cardId)}`;
  }
}

export function mountCardEvents(
  parent: HTMLElement,
  board: BoardState,
  card: TaskCard,
  events: readonly BoardEvent[],
): void {
  const section = document.createElement('section');
  section.className = 'card-events';
  const cardEvents = eventsForCard(events, card.id);
  divWithClass('card-events-title', section).textContent = `${EVENTS_TITLE_PREFIX}${String(cardEvents.length)}`;
  const list = divWithClass('card-event-list', section);
  if (cardEvents.length === 0) {
    divWithClass('card-event-empty', list).textContent = EMPTY_EVENTS_TEXT;
    parent.append(section);
    return;
  }
  for (const event of [...cardEvents].reverse()) {
    const item = divWithClass('card-event', list);
    divWithClass('card-event-summary', item).textContent = formatEventSummary(board, card.id, event);
    const timestamp = document.createElement('time');
    timestamp.className = 'card-event-time';
    timestamp.setAttribute('datetime', event.timestamp);
    timestamp.title = event.timestamp;
    timestamp.textContent = formatDisplayTime(event.timestamp);
    item.append(timestamp);
  }
  parent.append(section);
}
```

- [ ] **Step 3: Wire `formatDisplayTime` and `mountCardEvents` into `src/ui/surfaceRenderer.ts`**

1. Import `mountCardEvents` from `'./cardEvents.ts'` and `formatDisplayTime` from `'./formatTime.ts'`.
2. Remove local `formatCommentTime` helper together with its preceding comment (`// Local, readable time; ...`), and call `formatDisplayTime(comment.createdAtIso)` in `paintCommentList`.
3. In `paintDetailView`, right after `this.paintCommentSection(panel, state, card, detail);`, add:
```ts
    mountCardEvents(panel, state, card, this.events);
```

- [ ] **Step 4: Verify green + full suite + typecheck + lint**

1. Run targeted suites (`boardPersistenceSource`, `boardPersistencePanel`, `boardPersistenceStyles`, `boardPersistenceCommand`, `commentPanel`, `assigneePanel`, `createCard`) -> 0 failures.
2. `bun test` (0 failures)
3. `bun run typecheck` (exit 0)
4. `bun run lint` (exit 0)
5. Tick `6.1b` in `tasks.md`.

---

## Group 7: Full Run, Build, Verification, and Commit

### Task 7.1–7.4: Full check, build, `apply.md`, `verify.md`, validation, and single commit

- [ ] **Step 1 (Task 7.1):** Run `bun test` across the full suite (0 failures). Tick `7.1`.
- [ ] **Step 2 (Task 7.2):** Run `bun run format`, `bun run build` (rebuilding tracked `panel/main.js` and `panel/page.js`), and `bun run check` (`format:check`, `lint`, `typecheck`, `test`, `build`, `verify:manifest`) as separate single-command Shell calls until exit 0 with zero diagnostics. Tick `7.2`.
- [ ] **Step 3 (Task 7.3):**
  1. Write `openspec/changes/kanban-09-board-persistence/apply.md` recording:
     - branch `kanban-09-board-persistence` (no git worktree);
     - accumulated red->green evidence log across Groups `1`, `3`, `4`, `5`, `6` (test file, red failing count/reason, green passing count);
     - manifest capabilities unchanged (`['sessions']`);
     - deviations from `goals/` / `queue.md` (`applyBoardCommand` wrapper, unlogged `setBoardFilters` & no-op assignees, board-scoped `board.user_label_set`, unlimited card timeline, no `id`/`seq`);
     - open non-installed recommendations (80% storage warning `52,429` bytes, event-log compaction/rotation cap, UI timeline display count cap);
     - Risk 1–4 summary;
     - downstream guidance for slices `10`, `11` (page one-time import migrates BOTH board + event log; host service has no `host.storage`), `12`–`14`, `15`, `16`, `17`/`25` (compose `applyBoardCommand` calls, concat `events`, single atomic `saveBoard`), `18` (same command path as 10), `19` (new repository pruning operation + reconsider `storage.delete` boundary if queue's append-only assumption changes), `20`–`23` (idempotent repeat emits `[]`; `CARD_UPDATED_FIELDS` extension is additive across both serializers), `24`, `26`, `27`.
  2. Run `openspec validate kanban-09-board-persistence --json` and `openspec validate --all --json` as separate single-command Shell calls.
  3. Write `openspec/changes/kanban-09-board-persistence/verify.md` recording validation outputs, `bun run check` evidence, requirement/scenario coverage matrix, and exact post-archive `## Purpose` text for `openspec/specs/board-persistence/spec.md`.
  4. Tick `7.3`.
- [ ] **Step 4 (Task 7.4):** Tick `7.4`, verify `git ls-files openspec/changes/kanban-09-board-persistence/.openspec.yaml` prints empty and dotfiles under `.agents/` and `.cursor/` are untouched, inspect `git status --short -- src tests panel` to confirm ONLY the intended paths appear (`src/domain/{events,index}.ts`, `src/store/{boardRepository,index}.ts`, `src/ui/{boardReady,cardEvents,formatTime,surfaceRenderer}.ts`, `panel/{style.css,main.js,page.js}`, `tests/support/{host,panel}.ts`, `tests/boardPersistence{Domain,Store,Command,Styles,Source,Panel}.test.ts`, and updated `tests/{surface,createCard,editCommand,moveCommand,movePrompt,moveButtons,commentCommand,commentPanel,assigneeCommand,assigneePanelCommand,assigneePanel,cardDetail,cardDependenciesCommand,boardFiltersCommand}.test.ts`; stop on any unexpected path), stage explicit pathspecs `git add -- src tests panel openspec/changes/kanban-09-board-persistence ':(exclude)openspec/changes/kanban-09-board-persistence/.openspec.yaml'`, inspect `git diff --cached --name-only` (zero dotfile segments, zero unintended paths), and commit `feat(kanban-09): persist board event log and card timeline`.

---

## Phase D: Merge, Sync Specs, Archive, and Verify on `master`

Run strictly one command per Shell call (`required_permissions: ["all"]`) after Task `7.4` passes:
- [ ] **D.1:** `git checkout master` -> `git merge --no-ff kanban-09-board-persistence -m "Merge branch 'kanban-09-board-persistence'"` -> verify `openspec/goals/**` untouched (`git diff --name-only master~1..master -- openspec/goals` prints empty).
- [ ] **D.2:** Run `openspec archive kanban-09-board-persistence --yes`, replace `TBD` `## Purpose` in `openspec/specs/board-persistence/spec.md` with the exact text recorded in `verify.md`, inspect merged modified specs under `openspec/specs/`, stage ONLY `git add -- openspec/specs openspec/changes ':(exclude)openspec/changes/**/.openspec.yaml'` (never staging `openspec/goals/hermes-kanban-board/queue.md`), inspect `git diff --cached --name-only` (MUST show zero path segments starting with `.` and zero `openspec/goals/` paths), and commit `chore(kanban-09): sync specs and archive change`.
- [ ] **D.3:** Inspect `git status --short` (only known `.agents/`, `.cursor/`, `queue.md`, and slice 07–08 `.openspec.yaml`) and run final `bun run check` on `master` (exit 0).
