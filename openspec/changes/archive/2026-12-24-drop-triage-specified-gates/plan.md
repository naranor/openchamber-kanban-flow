# Drop triageSpecified gates Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development to implement this plan task-by-task. Use superpowers:executing-plans only where subagents are unavailable. Track steps here and completed outcomes in [tasks.md](tasks.md).

**Goal:** Remove every runtime requirement on `triageSpecified`, send every unblock and resolve to Triage, and keep a card in Ready only when it meets Ready criteria.

**Architecture:** Domain unblock always moves to `triage`. Triage leave ignores the marker. After specify, decompose, repair, and any child or resource-wait change, a card is `ready` only when every direct child is Done or Archived and `resourceWait` is absent; otherwise a Ready/To Do card is `todo`. The dispatcher keeps start checks and does not move a Ready card to To Do for missing project, slots, or schedule.

**Tech Stack:** Strict TypeScript, Bun, `bun:test`, Biome, OpenSpec SuperSpec.

## Global constraints

- Follow [proposal](proposal.md), [design](design.md), and the delta specs in this change. Do not edit `openspec/changes/triage-decompose-children-ready`.
- Apply only on a user feature branch after `/opsx:apply`. Do not commit unless the user asks. Do not stage dotpaths.
- TDD: failing assertion first, then the smallest code change. Use `bun test` and `bun run check`.
- No new defaults, fallbacks, or limits.
- Ready criteria: no unfinished direct children and no `resourceWait`. Project is required to Start, not to enter Ready.

---

## Task 1: Unblock and resolve always Triage

**Contract:** [block-unblock](specs/block-unblock/spec.md)

**Files:** Modify `tests/blockUnblockDomain.test.ts`, `src/domain/board.ts`, and any service or e2e test that expects unblock or resolve to land outside Triage, including `tests/autonomyE2e.test.ts`.

- [ ] **Step 1:** In `tests/blockUnblockDomain.test.ts`, change unblock expectations that allow `ready` or `review` so the card is in `triage`. Cover cards with and without `triageSpecified`, `blockedFromReview: true`, and a direct child in `todo`. Change the resolve test so `columnId` is `triage`.
- [ ] **Step 2:** Run `bun test tests/blockUnblockDomain.test.ts`. Expect failure because unblock still returns Ready or Review for a specified card.
- [ ] **Step 3:** In `unblockCard` in `src/domain/board.ts`, set the destination to `triage`. Keep validation, block-field cleanup, `dispatchFailureCount` omission, and events.
- [ ] **Step 4:** Run the same test file and expect pass.
- [ ] **Step 5:** Run `bun test` and update remaining assertions that assumed unblock or resolve resumes Ready or Review.

## Task 2: Ready and To Do by Ready criteria

**Contract:** [column-placement](specs/column-placement/spec.md), [board-service](specs/board-service/spec.md), [triage-orchestration](specs/triage-orchestration/spec.md), [card-move](specs/card-move/spec.md), [card-dependencies](specs/card-dependencies/spec.md), [resource-locks](specs/resource-locks/spec.md)

**Files:** Modify `src/domain/board.ts`, `src/domain/resourceLocks.ts`, `src/service/triageWire.ts`, `src/ui/boardReady.ts`, and the tests that assert columns after specify, decompose, repair, child close, link, and resource wait.

- [ ] **Step 1:** Add failing tests for the Ready/To Do invariant: open child or `resourceWait` sends a Ready card to To Do; a To Do card that meets both criteria moves to Ready; a Ready leaf with no project stays in Ready.
- [ ] **Step 2:** Run those tests and confirm they fail on the current board.
- [ ] **Step 3:** Add one domain placement pass used after child, link, delete, and wait changes. It moves `ready` to `todo` when a criterion fails and `todo` to `ready` when both criteria hold. It ignores `triageSpecified` and does not move other columns.
- [ ] **Step 4:** In the Triage exit, delete the marker check. After leave, apply the same placement. Guest specify still calls specify, then leave.
- [ ] **Step 5:** After decompose and repair, place the parent and every new child with that same pass. Remove the repair stamp that exists only so leave can pass the marker check.
- [ ] **Step 6:** In `settleResourceLocks`, clear the wait, then use the same placement. Drop `triageSpecified === true`.
- [ ] **Step 7:** Update tests that expected a decomposed parent or a mid-level child to stay in To Do only because of the old leaf-only promotion, and tests that expected a qualifying To Do leaf to stay in To Do.
- [ ] **Step 8:** Run `bun test` and `bun run check`. Both must pass. Do not commit unless asked.
