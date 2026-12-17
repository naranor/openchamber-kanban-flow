# kanban-19-bulk-card-actions Implementation Plan

> **For agentic workers:** Implement on branch `kanban-19-bulk-card-actions` (no worktree). Follow `tasks.md` order: red tests → green → record in `apply.md`.

**Goal:** Multi-select bulk bar (status/archive/project/delete) plus dedicated `deleteCard` with journal prune/`seq` renumber and partial-success reporting.

**Architecture:** Domain `deleteCard(board, events, input)` returns a full replaced journal; `applyBoardCommand` takes optional `priorEvents` for that type only; service REPLACE vs APPEND; guest UI `src/ui/bulkCardActions.ts` freezes `selection ∩ visible` and walks sequential `applyAndSave`.

**Tech Stack:** TypeScript strict, Bun tests, OpenChamber host service + panel/page IIFE bundles, Biome.

**Exact refuse strings:** see `tasks.md` header.

---

## Task B / 0: Branch + baseline

- [ ] **Step 1:** Confirm foreign dirty only; `git checkout -b kanban-19-bulk-card-actions`; stage `openspec/changes/kanban-19-bulk-card-actions/` (no `.openspec.yaml`); planning commit.
- [ ] **Step 2:** Create `apply.md` stub; run `bun test`; record baseline.

## Task 1: Domain deleteCard

- [ ] **Step 1:** Add `tests/deleteCardDomain.test.ts` covering algorithm, D4 regression, priorEvents, chain forbid, primitives 26 (expect red).
- [ ] **Step 2:** Implement `deleteCard` in `src/domain/board.ts` + wire in `src/domain/events.ts` (`priorEvents`, REPLACE result, chain guard); store parsers unchanged except any new event kind (none).
- [ ] **Step 3:** `bun test tests/deleteCardDomain.test.ts` green; log in `apply.md`.

## Task 2: Service wire + wake

- [ ] **Step 1:** Extend `tests/service*.test.ts` for APPLY 28, nowIso reject, REPLACE persist, wake predicate (red).
- [ ] **Step 2:** Update `src/service/app.ts` apply branch + `src/service/dispatcher.ts` wake; rebuild `service/main.js`.
- [ ] **Step 3:** Service tests green; log.

## Task 3: Bulk UI

- [ ] **Step 1:** Add `tests/bulkCardActions*.test.ts` (+ panel/page) covering the full `tasks.md` §3.1 checklist (matrix/intercepts, filters freeze, cursor/badge, renderBoard each step, inventory) — expect red.
- [ ] **Step 2:** Implement `src/ui/bulkCardActions.ts`, mount from `surfaceRenderer.ts`, sequential glue in `boardReady.ts`, CSS in `panel/style.css`; rebuild `panel/*.js`.
- [ ] **Step 3:** UI tests green; log.

Binding: when plan and `tasks.md` differ in detail, **`tasks.md` wins**.

## Task 4: Plugin inventory

- [ ] **Step 1:** Assert APPLY 28 / no new bulk tool (red if needed).
- [ ] **Step 2:** Touch plugin allowlist only if required; rebuild `plugin/index.js`.

## Task 5–6: Check + verify + feat commit

- [ ] **Step 1:** `bun test`; `bun run format`; `bun run check`.
- [ ] **Step 2:** Finalize `apply.md` + write `verify.md`; `openspec validate kanban-19-bulk-card-actions`.
- [ ] **Step 3:** `bun run build`; stage explicit pathspecs; `feat(kanban-19): bulk card actions and deleteCard`.

## Task 7: Merge + archive

- [ ] **Step 1:** `git checkout master`; `git merge --no-ff kanban-19-bulk-card-actions`.
- [ ] **Step 2:** `openspec archive kanban-19-bulk-card-actions --yes`; fix TBD Purpose.
- [ ] **Step 3:** Stage `openspec/specs` + `openspec/changes` only; `chore(kanban-19): sync specs and archive change`; `bun run check`.
