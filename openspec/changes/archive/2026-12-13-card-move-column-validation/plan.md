# Column Placement Validation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Public card moves accept or refuse a target column from one domain function, including the Ready child rule and the Blocked-to-Triage rule.

**Architecture:** `columnPlacementTargets` in `src/domain/board.ts` is the only matrix. Public `moveCard` consults it after the same-column check. `moveCardInternal` does not. `triageSpecified: true` is set only by `recordTriageSpecified`, and specify/decompose run that command before moving the parent to To Do. The renderer and `kanban_move` call the same function or the service rule, not a second copy.

**Tech Stack:** TypeScript strict, Bun test, Biome, `@openchamber/sdk`.

## Global Constraints

- Comments in code in English.
- No new timeouts, quotas, retries, or silent defaults. `triageSpecified` is omitted when unset; only `true` is valid.
- Do not commit unless the user asks.
- Do not weaken Biome or TypeScript, and do not add ignore comments.
- `moveCardInternal` stays exempt from the gate. `completeCard`, `blockCard`, and `requestReview` keep using it.
- Closed child means `done` or `archived` (`isClosedColumn`). No direct children means the Ready child rule passes.
- Active error means column `blocked` and (`blockType` or `blockReason` is set).

---

## Task 1: Placement function

**Files:** `src/domain/board.ts`, `src/domain/index.ts`, `tests/cardMove.test.ts`

- [ ] **Step 1:** Write failing tests in `tests/cardMove.test.ts` for `columnPlacementTargets`: specified leaf in `todo` returns all eight ids; specified `todo` card with a child in `ready` returns `['triage']`; missing id throws `Card not found: <id>`.
- [ ] **Step 2:** Run `bun test tests/cardMove.test.ts` and confirm those tests fail.
- [ ] **Step 3:** Implement `columnPlacementTargets` per `specs/column-placement/spec.md` and export it from `src/domain/index.ts`.
- [ ] **Step 4:** Re-run `bun test tests/cardMove.test.ts` until the new tests pass.

## Task 2: Public moveCard refusals

**Files:** `src/domain/board.ts`, `tests/cardMove.test.ts`

- [ ] **Step 1:** Add failing tests for the five messages: Ready children list in `childCardsOf` order, `Card belongs in To Do`, `Cannot move card out of Blocked until the error is resolved` then success to `triage` keeping `blockReason`, `Card requires triage`, `Card requires review`. Assert the input board is unchanged on each throw.
- [ ] **Step 2:** Run `bun test tests/cardMove.test.ts` and confirm the new tests fail.
- [ ] **Step 3:** Call the check from public `moveCard` only, after same-column and before the open-parent gate.
- [ ] **Step 4:** Re-run the file. Update fixtures in this file that move a card with no marker or that leave an active block for a column other than `triage`, so living scenarios that should still succeed set `triageSpecified: true` and have no unfinished children.

## Task 3: Marker and chains

**Files:** `src/domain/board.ts`, `src/domain/events.ts`, `src/store/boardRepository.ts`, `src/service/triageWire.ts`, `tests/triageDomain.test.ts`

- [ ] **Step 1:** Add a failing round-trip test: `triageSpecified: true` survives serialize/deserialize; `false` throws `Invalid task record: malformed fields`.
- [ ] **Step 2:** Add a failing test that `recordTriageSpecified` sets the marker and `updatedAtIso` and leaves `columnId` unchanged.
- [ ] **Step 3:** Implement the field and the command. Place the JSON key immediately after `triageDecomposedChildIds`.
- [ ] **Step 4:** Change `expandSpecifyTriageCard` to `updateCard`, then `recordTriageSpecified`, then `moveCard` to `todo`. Insert `recordTriageSpecified` on the parent immediately before decompose's parent `moveCard`. Do not mark created children.
- [ ] **Step 5:** Run `bun test tests/triageDomain.test.ts tests/cardMove.test.ts`.

## Task 4: Unblock, cascade, start

**Files:** `src/domain/board.ts`, `src/domain/deleteCard.ts`, tests that cover unblock and parent close

- [ ] **Step 1:** Add failing tests: unblock without the marker lands in `triage`; specified card with an open child lands in `todo` instead of `ready`; parent close does not promote a child that fails the Ready rule; a specified leaf is promoted.
- [ ] **Step 2:** Adjust `unblockCard` destination after the living review/ready/todo choice.
- [ ] **Step 3:** Guard Ready promotion in the close cascade, unlink promotion, and `deleteCard` with `columnPlacementTargets`.
- [ ] **Step 4:** Make `validateCardReadyToStart` throw the Ready children message or `Card requires triage` when that card could not be in `ready`.
- [ ] **Step 5:** Run the touched test files.

## Task 5: UI and kanban_move

**Files:** `src/ui/surfaceRenderer.ts`, plugin move tool, `tests/moveButtons.test.ts`, `tests/movePrompt.test.ts`

- [ ] **Step 1:** Add a failing UI test: a specified `todo` card with a child in `todo` offers Triage and Blocked, and a drop on Ready does not call `onMoveCard`.
- [ ] **Step 2:** Build the Move options from `columnPlacementTargets` minus the current column, plus Blocked when the source is not `done`, `archived`, or `blocked`.
- [ ] **Step 3:** From Blocked, Triage calls `onMoveCard`; Done still opens the complete prompt.
- [ ] **Step 4:** In the plugin, allow `kanban_move` from `blocked` to `triage` to apply `moveCard`. Keep `kanban_unblock` for every other blocked-source target.
- [ ] **Step 5:** Run `bun test tests/moveButtons.test.ts tests/movePrompt.test.ts` and the plugin test that covers `kanban_move`.

## Task 6: Full check

- [ ] **Step 1:** Run `bun test`.
- [ ] **Step 2:** Run `bun run typecheck`.
- [ ] **Step 3:** Fix only failures caused by this gate. Do not silence the linter.
- [ ] **Step 4:** Do not commit unless the user asks.
