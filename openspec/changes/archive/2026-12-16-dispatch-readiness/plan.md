# Dispatch readiness Implementation Plan

> **For agentic workers:** Implement on branch `dispatch-readiness` in this checkout. Do not create a git worktree.

**Goal:** A board default project lets a ready card without a project start when the cap is set, and an unset cap is explained to the board and to `kanban_diagnostics`.

**Architecture:** `defaultProjectId` lives on `BoardState` and rides `setBoardDispatcherSettings`. Agent create resolves it before the existing ready-project assert. `prepareNextClaim` stamps it with `setCardAssignee` immediately before preflight. `explainDispatchIdle` is the single report for the panel and `GET /v1/boards/:slug/dispatch-idle`.

**Tech Stack:** TypeScript strict, Bun test, existing domain/service/plugin/UI layout.

---

## Task 1: Domain default project

- [ ] **Step 1:** In `src/domain/board.ts`, add `defaultProjectId?: string` on `BoardState` and `defaultProjectId?: string | null` on `SetBoardDispatcherSettingsInput`. In `setBoardDispatcherSettings`, treat `undefined` as keep, `null` as omit, blank trim as throw `Default project id is required`, otherwise store verbatim. Strip the previous key the same way the numeric keys are stripped before the return object.

- [ ] **Step 2:** Add `resolveAgentAssigneeProject(board, columnId, requested)` next to `assertAgentCreateColumn`. Non-blank string returns itself. `ready` plus missing/blank request returns `board.defaultProjectId` when that value trims non-empty. Otherwise return `requested`.

- [ ] **Step 3:** In `createCard`, when `input.agentPlacement === true`, replace the project passed to `assertAgentCreateColumn` and `storedAssignee` with the resolver result.

- [ ] **Step 4:** In `src/domain/agentGraph.ts`, resolve before `assertAgentCreateColumn`. Keep the blank-string throw for non-ready nodes on the raw value.

- [ ] **Step 5:** Export the resolver from `src/domain/index.ts` if it is not already re-exported.

- [ ] **Step 6:** Add `tests/dispatchReadinessDomain.test.ts` covering the five create scenarios in the board-dispatcher spec. Run `bun test tests/dispatchReadinessDomain.test.ts`.

## Task 2: Persistence

- [ ] **Step 1:** In `src/store/boardRepository.ts` parse `defaultProjectId` only when the key is present: non-blank string stored verbatim, anything else throws `Invalid board payload in storage`.

- [ ] **Step 2:** Serialize it after `nudgeMaxAttempts` and before `maxAttachmentBytes`.

- [ ] **Step 3:** Extend the domain test file or add `tests/dispatchReadinessStore.test.ts` for round-trip, omit, and blank. Run that file.

## Task 3: Claim and idle report

- [ ] **Step 1:** Add `src/domain/dispatchIdle.ts` exporting `explainDispatchIdle` and the reason type. Use `cardsInColumn`, `openParentsOf`, and the open-parent message already thrown by `validateCardReadyToStart` (call it only to reuse the message, or format with the same helper the validator uses). Compare `scheduledAtIso > nowIso` as strings. Export from `src/domain/index.ts`.

- [ ] **Step 2:** In `src/service/dispatcher.ts` `prepareNextClaim`, before `validateCardReadyToStart`, if the candidate has no `assigneeProjectId` and `board.defaultProjectId` is set, `setCardAssignee` and append a stamped `card.assigned` event. Continue the try/catch on the updated board.

- [ ] **Step 3:** Tests in `tests/dispatchReadinessDispatcher.test.ts`: cap 1 + default `p1` claims the unassigned ready card and the event kind is `card.assigned`; unset cap returns `prepared: undefined` even with a default; idle messages for the four codes. Run that file.

## Task 4: Service and plugin

- [ ] **Step 1:** In `src/service/app.ts`, add `defaultProjectId` to the settings allow-list. Accept `null` or a non-blank string. Reject a blank string and a non-string. Pass the key into the command input.

- [ ] **Step 2:** Add `GET` path suffix `/dispatch-idle` beside the `/cards` route. Load the board, call `explainDispatchIdle(board, options.nowIso())`, return `{ reasons }`.

- [ ] **Step 3:** Replace `ORCHESTRATOR_PROTOCOL` in `src/domain/board.ts` and `src/plugin/intakeTools.ts` with the string in the session-start delta. Add `kanban_diagnostics` next to `kanban_projects` in `intakeTools`. Register it from `intakeTools()`.

- [ ] **Step 4:** Service and plugin tests for the acceptance lines and for settings wire set/clear. Confirm `APPLY_TYPES` length expectations stay 41. Run `bun test tests/agentIntake.test.ts tests/service.test.ts`.

## Task 5: UI

- [ ] **Step 1:** Add `defaultProjectId: string` to `DispatcherSettingsDrafts`. `draftsFromBoard` uses the stored id or `''`. `parseDispatcherSettingsDrafts` returns `defaultProjectId: string | null` (`null` when trim is empty, otherwise the trimmed? No: store verbatim non-blank draft; empty trim is `null`). Spec says empty sends null and a typed id is stored verbatim, so do not trim a non-blank draft. Hint text `Empty leaves the default project off`. Mount the field in the concurrency group with `mountTextField`.

- [ ] **Step 2:** Thread the new field through `SurfaceHandlers.onSetBoardDispatcherSettings` and `boardReady.ts` so it is on the same `setBoardDispatcherSettings` apply as the numbers.

- [ ] **Step 3:** In `surfaceRenderer.ts` `renderBoard`, after the header/filters and before `.board-columns`, if `explainDispatchIdle` returns reasons, append `section.board-dispatch-idle` with one element per reason. Pass `new Date().toISOString()` as `nowIso`.

- [ ] **Step 4:** Extend `tests/dispatcherUi.test.ts` or add `tests/dispatchReadinessUi.test.ts`. Run it.

## Task 6: Full check

- [ ] **Step 1:** `bun test`
- [ ] **Step 2:** `bun run check`
- [ ] **Step 3:** Mark every task checkbox in `tasks.md`. Write `apply.md` noting branch `dispatch-readiness` and that no worktree was used.
