# Triage decompose children land in Ready — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** After triage decompose, a new child with no direct child in that graph is in `ready`, including a child nested under another new child; a new child that parents another new child stays in `todo` until those children close.

**Architecture:** One change in `expandDecomposeTriageCard`. Keep create-in-`todo`, links, then markers, then explicit `moveCard` to `ready`. Drop the skip that treats a sibling parent link as a reason to stay in `todo`. Mark each mid-level created parent with `triageDecomposedChildIds` of its direct created children so `joinDecomposedParents` already promotes it. Do not change `moveCard` placement or the unfinished-children Ready gate.

**Tech Stack:** TypeScript strict, Bun, `bun:test`, domain commands in `src/domain/board.ts`, expand in `src/service/triageWire.ts`.

## Global Constraints

- A parent enters Ready only when every direct child is Done or Archived.
- Child start, claim, review, and done ignore parent status.
- No new limits, retries, timeouts, or implicit defaults.
- Comments in code are English.
- Do not weaken Biome or TypeScript, and do not add ignore directives.
- Do not commit unless the user explicitly asks in this session.

## File structure

- Modify: `src/service/triageWire.ts` — command list inside `expandDecomposeTriageCard` only.
- Modify: `tests/triageDecomposeJoin.test.ts` — sibling-link expectation and one join case.
- Do not edit `src/domain/board.ts`. Join and placement already implement the gate.

---

### Task 1: Nested leaf moves to ready

**Files:**
- Modify: `src/service/triageWire.ts` (the block after `setTriageDecomposedMarker` on the triage card, about lines 210–227)
- Test: `tests/triageDecomposeJoin.test.ts` (test `decompose leaves a sibling-linked child and its parent in todo`)

**Interfaces:**
- Consumes: `expandDecomposeTriageCard(board, cardId, parent, children, links, nowIso, newId): BoardCommand[]` and `DecomposeLinkWire.parentChildIndex`.
- Produces: the same function. Extra commands are `setTriageDecomposedMarker` on mid-level children and `moveCard` to `ready` for graph leaves. `BoardCommand` types already exist.

- [ ] **Step 1: Rewrite the failing test**

In `tests/triageDecomposeJoin.test.ts`, replace the test name and the three column expectations. Keep the same arrange (children `A` and `B`, links to `t`, plus `{ childIndex: 1, parentChildIndex: 0 }`, ids `a` then `b`).

```ts
  test('decompose puts a nested leaf in ready and leaves its parent in todo', () => {
    const state = board([card('t', 'triage')]);
    const commands = expandDecomposeTriageCard(
      state,
      't',
      undefined,
      [{ title: 'A' }, { title: 'B' }],
      [
        { childIndex: 0, parentCardId: 't' },
        { childIndex: 1, parentCardId: 't' },
        { childIndex: 1, parentChildIndex: 0 },
      ],
      NOW,
      (() => {
        const ids = ['a', 'b'];
        return () => ids.shift() ?? 'extra';
      })(),
    );
    const result = applyBoardCommandChain(state, commands, 0);
    const byId = new Map(result.board.tasks.map((task) => [task.id, task]));
    expect(byId.get('b')?.columnId).toBe('ready');
    expect(byId.get('a')?.columnId).toBe('todo');
    expect(byId.get('a')?.triageDecomposedChildIds).toEqual(['b']);
    expect(byId.get('t')?.columnId).toBe('todo');
    expect(byId.get('t')?.triageDecomposedChildIds).toEqual(['a', 'b']);
  });
```

- [ ] **Step 2: Run the test and confirm it fails**

Run: `bun test tests/triageDecomposeJoin.test.ts`

Expected: FAIL on `byId.get('b')?.columnId` — received `'todo'`.

- [ ] **Step 3: Change the expand**

In `src/service/triageWire.ts`, replace the loop that skips `blockedBySibling` and `parentOfSibling` with two loops. Leave the root marker command as it is (it already pushes `createdChildIds` for the triage card). Insert immediately after that push:

```ts
  for (let index = 0; index < createdChildIds.length; index += 1) {
    const childId = createdChildIds[index];
    if (childId === undefined) {
      continue;
    }
    const directChildIds: string[] = [];
    for (const link of links) {
      if (link.parentChildIndex !== index) {
        continue;
      }
      const directId = createdChildIds[link.childIndex];
      if (directId !== undefined) {
        directChildIds.push(directId);
      }
    }
    if (directChildIds.length === 0) {
      continue;
    }
    commands.push({
      type: 'setTriageDecomposedMarker',
      input: { id: childId, childIds: directChildIds, nowIso },
    });
  }
  for (let index = 0; index < createdChildIds.length; index += 1) {
    const childId = createdChildIds[index];
    const parentsAnotherChild = links.some((link) => link.parentChildIndex === index);
    if (parentsAnotherChild || childId === undefined) {
      continue;
    }
    commands.push({
      type: 'moveCard',
      input: { id: childId, columnId: 'ready', nowIso },
    });
  }
```

Delete the old loop that computed `blockedBySibling`. Do not move a card that `parentsAnotherChild`. Do not create children with `columnId: 'ready'` on `createCard`.

- [ ] **Step 4: Re-run**

Run: `bun test tests/triageDecomposeJoin.test.ts`

Expected: PASS, including `decompose puts children linked only to the parent in ready`.

- [ ] **Step 5: Commit**

Do not commit unless the user explicitly asks. When they do, stage only `src/service/triageWire.ts` and `tests/triageDecomposeJoin.test.ts` (no dotfiles).

---

### Task 2: Mid-level parent joins when the leaf closes

**Files:**
- Test: `tests/triageDecomposeJoin.test.ts` (new test next to the nested-leaf test)
- Modify: none in domain code if Task 1 set the marker. `joinDecomposedParents` in `src/domain/board.ts` already promotes a `todo` parent that has `triageDecomposedChildIds` when every direct child is closed.

**Interfaces:**
- Consumes: the board produced by the Task 1 expand (`a` in `todo` with marker `['b']`, `b` in `ready`, `t` in `todo`).
- Produces: no new export. `completeCard` moves `a` to `ready` and emits `card.moved` with `cascade: true`.

- [ ] **Step 1: Add the failing-if-marker-missing test**

```ts
  test('closing the nested leaf joins its parent to ready and leaves the triage card in todo', () => {
    const state = board([card('t', 'triage')]);
    const commands = expandDecomposeTriageCard(
      state,
      't',
      undefined,
      [{ title: 'A' }, { title: 'B' }],
      [
        { childIndex: 0, parentCardId: 't' },
        { childIndex: 1, parentCardId: 't' },
        { childIndex: 1, parentChildIndex: 0 },
      ],
      NOW,
      (() => {
        const ids = ['a', 'b'];
        return () => ids.shift() ?? 'extra';
      })(),
    );
    const decomposed = applyBoardCommandChain(state, commands, 0);
    const closed = applyBoardCommand(decomposed.board, {
      type: 'completeCard',
      input: { id: 'b', summary: 'leaf', nowIso: NOW },
    });
    const byId = new Map(closed.board.tasks.map((task) => [task.id, task]));
    expect(byId.get('b')?.columnId).toBe('done');
    expect(byId.get('a')?.columnId).toBe('ready');
    expect(byId.get('t')?.columnId).toBe('todo');
    expect(
      closed.events.some(
        (event) =>
          event.kind === 'card.moved' &&
          event.cardId === 'a' &&
          event.fromColumnId === 'todo' &&
          event.toColumnId === 'ready' &&
          event.cascade === true,
      ),
    ).toBe(true);
  });
```

`applyBoardCommand` is already imported in this file.

- [ ] **Step 2: Run**

Run: `bun test tests/triageDecomposeJoin.test.ts`

Expected: PASS. If `a` stays `todo`, the mid-level `setTriageDecomposedMarker` from Task 1 did not run before the leaf `moveCard`; fix that order, do not change `joinDecomposedParents`.

- [ ] **Step 3: Commit**

Do not commit unless the user explicitly asks. Same two paths as Task 1.

## Spec coverage

- Nested leaf in `ready`, parent child in `todo` with marker `['b']`, triage marker `['a','b']`: Task 1.
- Flat children already in `ready`: existing test, left unchanged.
- Parent with an open child cannot enter `ready`: existing placement tests, no domain edit.
- Mid-level join on leaf close, triage card stays `todo`: Task 2.
- `triage-orchestration` chain order (create in `todo`, link, markers, leaf moves, `recordTriageSpecified`, `leaveTriageToTodo`, `recordTriageDecomposed`): Task 1 keeps that order.
