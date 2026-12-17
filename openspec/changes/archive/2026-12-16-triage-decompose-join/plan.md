# Triage decompose join Implementation Plan

> **For agentic workers:** Implement on branch `triage-decompose-join` in this checkout. Do not create a git worktree. Do not spawn subagents.

**Goal:** A triage card is claimed by the dispatcher with the UI closed, decomposes into children that can start, and after those children are done the parent returns to ready, runs as the assembler, and can reach done. Replay does not create a second child batch.

**Architecture:** `blockingOpenParentsOf` is the start and done gate. Decompose still builds the graph, then moves unblocked children to `ready`. Closing the last child moves the `todo` parent to `ready`. The dispatcher claims `triage` cards in place via `triageAgentPending` and `sessions.start` with `buildTriageAgentPrompt`. Joined parents use the existing ready claim plus an Assembler section. `autoDecompose` is ignored and the settings switch is removed.

**Tech Stack:** TypeScript strict, Bun test, existing domain/service/UI layout.

---

## Task 1: Blocking parents and join

- [ ] **Step 1:** Add `blockingOpenParentsOf` next to `openParentsOf`. Export it from `src/domain/index.ts`.

- [ ] **Step 2:** Replace the open-parent check in `validateCardReadyToStart`, `openParentsStartMessage`, `listDispatchClaimCandidates`, `moveCardInternal` done/review gate, unlink promotion, and the parent-close cascade condition with `blockingOpenParentsOf`. In `linkCardParent`, skip the ready-to-todo demotion when `parent.triageDecomposedChildIds` includes the child.

- [ ] **Step 3:** At the end of a close transition in `moveCardInternal`, for each parent of the moved card that is in `todo`, has `triageDecomposedChildIds`, and whose direct children are all closed, set that parent to `ready`.

- [ ] **Step 4:** Add `cascadeDecomposeJoin(prev, next, timestamp)` in `src/domain/events.ts` and append it wherever `cascadeDirectChildren` is appended for a command that can close a card (`moveCard`, `completeCard`, `approveReview`, and the other close handlers that already cascade children).

- [ ] **Step 5:** Use `blockingOpenParentsOf` in `src/domain/dispatchIdle.ts` and in `readyEligible` inside `wakeModeAfterApply`.

- [ ] **Step 6:** Add `tests/triageDecomposeJoin.test.ts` for start-while-parent-open, a second real parent still blocking, last child join, and a partial close. Run `bun test tests/triageDecomposeJoin.test.ts`.

## Task 2: Chain, fields, prompt

- [ ] **Step 1:** On `TaskCard` add `triageAgentError?: string` and `triageAgentPending?: true`. Parse and serialize them beside `triageDecomposedChildIds`. Blank error and `false` pending throw `Invalid board payload in storage`.

- [ ] **Step 2:** In `expandDecomposeTriageCard`, after the marker command, append `moveCard` to `ready` for each child that `blockingOpenParentsOf` would treat as clear once the marker exists. Apply the chain in order so the marker is visible before those moves. Do not move a child that has another blocking parent.

- [ ] **Step 3:** In `leaveTriageToTodo`, omit `assigneeSessionId`, `triageAgentPending`, and `triageAgentError`.

- [ ] **Step 4:** Add `buildTriageAgentPrompt(board, card, boardSlug)` with the lines required by the dispatcher spec. In `buildSessionStartPrompt`, when `triageDecomposedChildIds` is set, append an `Assembler:` section that includes `kanban_show`, each child id, `workReport`, `completionSummary`, and `kanban_complete`.

- [ ] **Step 5:** Extend the domain test file for three ready children, a sibling left in `todo`, store round-trip, and the assembler line absent without the marker. Run that file.

## Task 3: Dispatcher

- [ ] **Step 1:** Add `dispatchSlotCount` in `src/service/dispatcher.ts`: running cards plus triage cards with pending or `assigneeSessionId`. Use it for the global cap and the per-project cap.

- [ ] **Step 2:** After the ready loop finds no claim, iterate triage candidates from `cardsInColumn(board, 'triage')` with the filters in the spec. Stamp `defaultProjectId` via `setCardAssignee` when the card has no project. Phase 1 writes `triageAgentPending: true`, omits `triageAgentError`, and does not change `columnId`. `PreparedClaim` gains `kind: 'ready' | 'triage'`. The prompt for `triage` is `buildTriageAgentPrompt`.

- [ ] **Step 3:** `applyHostStartFailure` for a pending triage card omits pending, sets `triageAgentError` to the error text, and applies the existing limit/park path without requiring a `running` rollback. `commitClaimAfterStart` for `kind: 'triage'` attaches `assigneeSessionId` while the card is still `triage` and omits pending. A race that already has a session skips attach.

- [ ] **Step 4:** `wakeModeAfterApply` for `createCard` and `createCardGraph` returns `claim` when a new task is in `triage`.

- [ ] **Step 5:** Dispatcher tests for cap unset, ready-before-triage, success prompt, stored error, retry on the next call, and assembler prompt. Run `bun test tests/serviceDispatcher.test.ts tests/triageDecomposeJoin.test.ts`.

## Task 4: Service events and acceptance

- [ ] **Step 1:** In `findSessionCards`, terminal scope also matches `columnId === 'triage'`. Add plan kind `triage-retry` with the spec error strings. `commandForPlan` is not review. The app handler applies a domain clear: omit session and pending, set `triageAgentError`, stay in `triage`, then `schedulePass(slug, 'claim')`.

- [ ] **Step 2:** Ask events (`question-asked`, `permission-asked`) do not change a triage-column card.

- [ ] **Step 3:** On mutating specify/decompose, if the card had `assigneeSessionId` before the chain, call the existing `bestEffortStop` after write. Do not stop on the idempotent notice path.

- [ ] **Step 4:** Service test without a UI host: board with cap and project, create triage card, flush claims, assert session start prompt, apply three-child decompose, assert children `ready` and parent `todo`, complete children, assert parent `ready`, flush claims, assert assembler prompt, complete parent to `done`, replay decompose, assert one batch. Run that test.

## Task 5: UI

- [ ] **Step 1:** Delete `trackAutoDecompose`, `resetTriageSeedForSlug`, `knownTriageIdsBySlug`, and `priorTaskIdsBySlug` usage from `src/ui/boardReady.ts`. Keep `onTriageDecompose` for the manual button.

- [ ] **Step 2:** Remove the Auto-decompose switch, `onAutoDecompose`, and `submitAutoDecomposeFilter` from `boardFilters.ts` and `surfaceRenderer.ts`.

- [ ] **Step 3:** In `paintTriageSection`, when `card.triageAgentError` is set, render it with `alertWithClass('card-triage-error', ...)` so it has `role="alert"`.

- [ ] **Step 4:** Update `tests/surface.test.ts`, `tests/commentPanel.test.ts`, and `tests/assigneePanel.test.ts` so they do not require the Auto-decompose label. Add a render assertion for `triageAgentError`.

## Task 6: Check

- [ ] **Step 1:** Run `bun test`.

- [ ] **Step 2:** Run `bun run check`.

- [ ] **Step 3:** Fix product code until both pass. Do not edit linter config, do not add `#` ignore directives, and do not introduce a numeric default.
