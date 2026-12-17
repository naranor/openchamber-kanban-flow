# Implementation Plan: ready-request-triage

> TDD where new behavior is specified. Work on branch `ready-request-triage` (no worktree).

## Chunk A — Placement + Start (tasks 1.x)

### Task 1.1–1.3

**Files:** `src/domain/board.ts`, `tests/columnPlacement.test.ts`, existing start/validate tests

**Steps:**
1. Failing tests: unmarked todo→ready succeeds; unmarked ready Start succeeds; triage (marked/unmarked) public move to todo throws `Card requires triage`; unmarked child promotes when parent done.
2. Edit `placementColumnIds`: drop `card.triageSpecified !== true` from the Triage-only OR; if `columnId === 'triage'` return `[]`.
3. Keep `assertColumnPlacement` message `Card requires triage` when target not allowed and card is in triage / needs that refusal path.
4. Delete `triageSpecified` check in `validateCardReadyToStart`.
5. Fix any tests that encoded the old gate.

### Task 1.4

Cover promotion in card-dependencies tests if living suite asserts unmarked not promoted.

## Chunk B — requestTriage (tasks 2.x)

**Files:** `src/domain/board.ts`, `src/domain/events.ts`, `src/store/boardRepository.ts`, timeline UI label site, tests

**Steps:**
1. Failing tests for success/blank/missing/same-column/running leave/event order.
2. Implement `requestTriage` mirroring block leave-running close (`closeOpenRunAttemptAt` with `'blocked'`, reason).
3. Add event kind + apply dispatch + serialize/parse + timeline string `Triage requested: ${reason}`.

## Chunk C — Service/plugin (tasks 3.x)

**Files:** `src/service/app.ts`, `src/plugin/index.ts`, tests, `bun run build`

**Steps:**
1. `APPLY_TYPES` + wire path for `requestTriage`.
2. Register tool; boardSlug required; rebuild.

## Chunk D — Verify (tasks 4.x)

`bun run check`; rebuild panel if timeline/label paths touch guest UI.
