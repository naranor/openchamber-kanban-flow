# Unattended review and goal Implementation Plan

> **For agentic workers:** Implement on branch `unattended-review-and-goal` in this checkout. Do not create a git worktree. Do not spawn subagents. The user forbade `.worktrees/`, push, and pull requests.

**Goal:** Under `auto-approve` or `agent-review`, a card goes `running → review → done` with no person. A goal card reaches `done` or `review` from a judge session while the UI is closed. PR-field cards stay on the living gate.

**Architecture:** `reviewPolicy` is a board setting. Omitted means `human`. Auto-approve is a helper after `requestReview`. Agent-review and the goal judge are dispatcher claims shaped like triage: phase 1 under the mutex, `sessions.start` outside, attach after. The judge calls `kanban_goal_verdict`, which uses living `applyGoalJudge`. The service does not call a model.

**Tech Stack:** TypeScript strict, Bun test, existing domain and service layout.

## Global Constraints

- `reviewPolicy` omitted means `human`. Do not invent another default.
- Do not call `host.generate` or `generateText` from `src/service/**`.
- Do not auto-approve, agent-claim, or judge-complete a card that has `prCompletionContract` or `prBoundUrl`.
- Do not add a timer, a numeric limit, or `contributes.schedule`.
- `maxConcurrentRunning` unset starts zero sessions, including review and judge.
- Goal worker `turn-failed` and ask events stay ignored.
- Do not stage `dev/hermes-kanban-prompt-re/` or new dotpaths.

---

## Task 1: Review policy

**Files:** `src/domain/board.ts`, `src/store/boardRepository.ts`, `src/ui/boardDispatcherSettings.ts`, `src/service/app.ts`, `tests/reviewPolicy.test.ts`

- [ ] **Step 1:** Write tests that omitted policy resolves as human, `agent-review` round-trips, `skip` fails load and settings, and null omits the key.

- [ ] **Step 2:** Run `bun test tests/reviewPolicy.test.ts` and confirm failure.

- [ ] **Step 3:** Add the field, the settings patch, load, and serialize. Wire the dialog control and the apply settings keys.

- [ ] **Step 4:** Re-run the test file.

## Task 2: Auto-approve

**Files:** `src/service/app.ts`, `tests/reviewPolicy.test.ts`

- [ ] **Step 1:** Test `requestReview` under `auto-approve` with no PR field ends in `done` with `workReport` kept. With `prCompletionContract`, the card stays in `review` and the checks port is not called. Omitted policy stays in `review`.

- [ ] **Step 2:** Run the test and confirm failure.

- [ ] **Step 3:** Add one helper used by apply, the session-event review path, and idle review.

- [ ] **Step 4:** Re-run the test file.

## Task 3: Agent review claim

**Files:** `src/domain/board.ts`, `src/domain/index.ts`, `src/service/dispatcher.ts`, `tests/reviewPolicy.test.ts`

- [ ] **Step 1:** Test unset cap starts nothing; one slot prefers ready over review; a PR review card is skipped; attach leaves `columnId` `review`.

- [ ] **Step 2:** Run the test and confirm failure.

- [ ] **Step 3:** Add begin, attach, fail, prompt, candidate list, and slot count. Order is ready, triage, review, goal judge.

- [ ] **Step 4:** Re-run the test file.

## Task 4: Review verdict

**Files:** `src/service/sessionEvents.ts`, `src/service/app.ts`, `tests/reviewPolicy.test.ts`

- [ ] **Step 1:** Test review-session `turn-finished` clears `assigneeSessionId` and does not change `dispatchFailureCount`. Reject to `ready` then a claim starts a worker whose prompt contains the reason. Approve ends in `done` and stops the session.

- [ ] **Step 2:** Run the test and confirm failure.

- [ ] **Step 3:** Extend lookup and the review-agent plan. Stop the session after approve and reject. Wake claim on reject to ready.

- [ ] **Step 4:** Re-run the test file.

## Task 5: Goal judge

**Files:** `src/domain/board.ts`, `src/domain/goalLoop.ts`, `src/plugin/index.ts`, `src/service/app.ts`, `src/service/dispatcher.ts`, `src/service/sessionEvents.ts`, `tests/goalJudgeSession.test.ts`

- [ ] **Step 1:** Test a goal `turn-finished` with reply `shipped` sets `goalAwaitingJudge` and stays `running`. `kanban_goal_verdict` match under `auto-approve` ends in `done` with no `generateText`. Omitted policy ends in `review`. A PR field ends in `review`, not `done`. A repeated hash does not move the column.

- [ ] **Step 2:** Run `bun test tests/goalJudgeSession.test.ts` and confirm failure.

- [ ] **Step 3:** Implement the marker, the judge claim, and the plugin tool. Chain complete or request-review after a judged match. Stop sessions as specified.

- [ ] **Step 4:** Re-run the test file.

## Task 6: Protocol and check

**Files:** `src/domain/board.ts`, `tests/sessionStart.test.ts` or the existing prompt test

- [ ] **Step 1:** Assert the start prompt contains the QA and release sentence.

- [ ] **Step 2:** Add the sentence to `SESSION_START_PROTOCOL`.

- [ ] **Step 3:** Run `bun test` and `bun run check`.

---

## Commit notes

Commit implementation only when the pipeline step says so. Do not use `--no-verify`. Do not push.
