# Column select-all cards Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development
> to implement this plan task-by-task. Prefer TDD for helpers; UI paint can follow with focused tests.

**Goal:** While bulk checkboxes are shown, each column header can select or clear all **visible** cards in that column without touching other columns’ selection.

**Architecture:** Keep selection in `BulkSelection`. Add a pure toggle helper over `visibleCardsInColumn`. `SurfaceRenderer.paintColumn` mounts `input.board-column-select-all` with checked/indeterminate state and applies the helper on change, then `paint()`.

**Tech Stack:** TypeScript strict, Bun tests (`bun:test`), existing `surfaceRenderer` / `bulkCardActions`, Biome.

**Specs:** `openspec/changes/column-select-all-cards/specs/bulk-card-actions/spec.md`, `.../board-columns/spec.md`. **Design:** `design.md`.

---

## Task 1: Selection helpers + unit tests

**Files:** `src/ui/bulkCardActions.ts`, `tests/bulkCardActions.test.ts` (create if missing; else extend)

- [ ] **Step 1:** Write failing tests for `toggleColumnSelectAll(board, columnId, selectedIds) → nextIdSet` covering: select all visible; clear only that column; ignore filter-hidden; empty column returns same set
- [ ] **Step 2:** Implement `addAll` / `removeAll` on `BulkSelection` and the pure toggle helper using `visibleCardsInColumn`
- [ ] **Step 3:** Export a constant class name `BOARD_COLUMN_SELECT_ALL_CLASS = 'board-column-select-all'` next to `BULK_CHECKBOX_CLASS`
- [ ] **Step 4:** Run `bun test tests/bulkCardActions.test.ts` (or the chosen test file) until green

---

## Task 2: Paint column header checkbox

**Files:** `src/ui/surfaceRenderer.ts`, `panel/style.css` (only if layout needs it)

- [ ] **Step 1:** In `paintColumn`, compute `showBulkCheckbox` the same way as `paintCard`
- [ ] **Step 2:** When shown and `cards.length > 0`, mount checkbox with class `board-column-select-all`, `aria-label` `Select all cards in ${title}`
- [ ] **Step 3:** Set `checked` when every visible id is selected; set `indeterminate` when some but not all; otherwise unchecked
- [ ] **Step 4:** On `change`, apply toggle helper into `bulkSelection`, call `paint()`; stop click/keydown propagation
- [ ] **Step 5:** When `cards.length === 0` and bulk chrome on, omit or disable the control
- [ ] **Step 6:** Add minimal flex alignment CSS only if the header misaligns (reuse existing gap tokens; no new invented limits)

---

## Task 3: Regression / check

- [ ] **Step 1:** Add or extend a test that asserts the header control class / behavior contract if the suite already paints columns in jsdom; otherwise rely on helper tests + manual smoke note in apply
- [ ] **Step 2:** Run `bun run check`
- [ ] **Step 3:** Commit only when the user asks

---

## Done when

- Delta scenarios for select-all / clear column / hidden / indeterminate / empty are covered by tests or explicit verify notes
- `bun run check` green
- No domain/service wire changes
