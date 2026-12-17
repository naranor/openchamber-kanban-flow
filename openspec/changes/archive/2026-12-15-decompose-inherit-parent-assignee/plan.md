# Decompose inherit parent assignee — Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development
> to implement this plan task-by-task. Owner forbade worktrees — implement on feature branch in the main checkout.

**Goal:** Decompose children without an explicit project get the triage parent's `assigneeProjectId`.

**Architecture:** One-line policy in `expandDecomposeTriageCard` (`src/service/triageWire.ts`): resolve child assignee as explicit non-blank wire value, else parent `assigneeProjectId`, else skip `setCardAssignee`. Prove via service decompose apply tests.

**Tech Stack:** TypeScript, Bun test, existing `decomposeTriageCard` apply path.

---

## Task 1: Expand inherit

- [ ] **Step 1:** Add failing test in `tests/service.test.ts` (or focused triage wire test): triage parent with `assigneeProjectId: 'p-parent'`, decompose one child without assignee → child has `assigneeProjectId: 'p-parent'` and `card.assigned` before link events.
- [ ] **Step 2:** Add tests: explicit child `assigneeProjectId: 'p-child'` wins over parent; parent without assignee → child omits assignee.
- [ ] **Step 3:** Run the new tests — expect fail.
- [ ] **Step 4:** In `expandDecomposeTriageCard`, after optional description update, set:
  - `explicit = child.assigneeProjectId` when defined and trim ≠ `''`
  - else `parent.assigneeProjectId` when parent has non-blank
  - if resolved, push `setCardAssignee` with that `projectId`
- [ ] **Step 5:** Re-run new tests — expect pass.
- [ ] **Step 6:** Commit on feature branch: `feat: decompose children inherit parent assignee`

## Task 2: Quality

- [ ] **Step 1:** `bun run check`
- [ ] **Step 2:** Write `apply.md` receipt (iteration 1, worktree N/A)
