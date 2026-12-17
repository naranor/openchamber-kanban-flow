# Autonomy E2E Contract Implementation Plan

> **For agentic workers:** Implement in this checkout on branch `autonomy-e2e-contract`. Do not create a git worktree.

**Goal:** Lock the W1–W7 chain as one closed-UI service test and document the five owner-set board fields.

**Architecture:** The test talks to `createServiceApp` the way `tests/triageDecomposeJoin.test.ts` and `tests/originDelivery.test.ts` do. Product code under `src/` stays unchanged. Fixture numbers are arguments inside the test.

**Tech Stack:** TypeScript, `bun:test`, existing service apply and session-event routes.

---

## Task 1: Spec is already the contract

- [ ] **Step 1:** Keep `specs/autonomy-chain/spec.md` as the only delta. Do not edit living specs during apply.

## Task 2: Happy path

- [ ] **Step 1:** Add `tests/autonomyE2e.test.ts`. Copy the memory-file `createServiceApp` setup from the triage service test. Pass `sessionControl.send` into an array and `startServiceSession` that records prompts and returns `sess-N`.
- [ ] **Step 2:** Migrate, then `setBoardDispatcherSettings` with `maxConcurrentRunning: 4`, `defaultProjectId: 'p1'`, `reviewPolicy: 'auto-approve'`, `waitingInputPollSeconds: 30`, `dispatchFailureLimit: 2`. These are fixture arguments.
- [ ] **Step 3:** `createCardGraph` one triage node with `callerSessionId: 'origin-1'`. `flushDispatcherPasses`. Expect one triage prompt.
- [ ] **Step 4:** `decomposeTriageCard` into two children linked only to the root. Flush. Expect child starts and the triage session stopped.
- [ ] **Step 5:** `requestReview` each child. Expect the root column `ready` after the last one. Flush. Expect an assembler prompt. `requestReview` the root. Expect root and children `done`.
- [ ] **Step 6:** Expect `sends` length 1, session `origin-1`, prompt contains `Kanban root <id> is done.`
- [ ] **Step 7:** Second `createServiceApp` on the same files, GET `/v1/document`. Expect `sends` still length 1. Repeat decompose. Expect notice `triage_children_already_created` and the same card count.
- [ ] **Step 8:** The file MUST NOT import `src/panel.ts`, `src/page.ts`, or `mountBoard`.

## Task 3: Failures

- [ ] **Step 1:** Unset cap: migrate, create a triage card, flush, expect zero starts.
- [ ] **Step 2:** Thrown start: settings include `dispatchFailureLimit: 1` and `maxConcurrentRunning: 1`. `startServiceSession` throws `Error('start failed')`. Create a `ready` card with `assigneeProjectId: 'p1'`. Flush. Expect column `blocked`, `blockType` `needs_input`, reason containing `start failed`.
- [ ] **Step 3:** Turn failure then resolve: start succeeds. `unblockCard` with `callerSessionId` equal to the assignee returns 400 `Worker cannot unblock a card`. POST `turn-failed` from `tests/support/sessionEvents.ts` for that session with limit 1. Expect `blocked`. `resolveBlockedCard` with `callerSessionId: 'orch'` and a decision. Flush. Expect the card `running` with a new session.

## Task 4: README

- [ ] **Step 1:** Add `## Autonomous mode` to `README.md` before `## License`. Name the five fields. State unset behavior in words. No digit in that section.
- [ ] **Step 2:** Test reads the file, slices that section, expects the five names and no `/\d/`.

## Task 5: Check

- [ ] **Step 1:** `bun test tests/autonomyE2e.test.ts`
- [ ] **Step 2:** `bun run check`
- [ ] **Step 3:** Mark `tasks.md` checkboxes. Do not stage `dev/hermes-kanban-prompt-re/`.
