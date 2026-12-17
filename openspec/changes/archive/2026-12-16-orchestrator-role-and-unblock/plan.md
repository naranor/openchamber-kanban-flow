# Orchestrator role and unblock Implementation Plan

> **For agentic workers:** Implement in this checkout on branch `orchestrator-role-and-unblock`. Do not create a git worktree.

**Goal:** A running-card session cannot unblock or move a foreign card; an orchestrator can unblock or resolve, and the card is claimed again.

**Architecture:** `classifySessionRole` is pure. The plugin reads `sessionID` and sends `callerSessionId`. The service enforces the same allowlist. `resolveBlockedCard` composes living unblock with a decision comment. Ask policy is an omit-when-unset board setting. Diagnostics append blocked cards.

**Tech Stack:** TypeScript strict, Bun test, domain in `src/domain`, service in `src/service`, plugin in `src/plugin`.

---

## Task 1: Role and resolver domain

- [ ] **Step 1:** Failing tests for `classifySessionRole` and `resolveBlockedCard`.
- [ ] **Step 2:** Implement both. Export from `src/domain/index.ts`. Register `resolveBlockedCard` on the command union and `APPLY_TYPES`.
- [ ] **Step 3:** `bun test` the new domain file.

## Task 2: Plugin and service gate

- [ ] **Step 1:** Failing plugin test: worker `kanban_unblock` does not POST; orchestrator does; foreign `kanban_move` does not POST; child `kanban_create` does.
- [ ] **Step 2:** Context `sessionID`, role GET, allowlist, `callerSessionId` on apply. Service refuses the same worker commands.
- [ ] **Step 3:** `kanban_resolve_blocked` and the twenty-five tool ids.

## Task 3: Ask policy and manifest

- [ ] **Step 1:** Failing settings and session-event tests for omitted, `stop`, and `auto-answer`.
- [ ] **Step 2:** Settings fields, host `answerPermission` / `answerForm`, poller resume guard, `package.json` `answers: true`.
- [ ] **Step 3:** Update manifest expectations in existing tests.

## Task 4: Show summary, diagnostics, protocol

- [ ] **Step 1:** Failing tests for `completionSummary` on show and blocked idle lines.
- [ ] **Step 2:** Show JSON, `kanban_show` line, `explainDispatchIdle`, protocol strings in domain and plugin.
- [ ] **Step 3:** `bun test` then `bun run check`.

## Task 5: Receipt

- [ ] **Step 1:** Flip every tasks.md checkbox. Write `apply.md` with branch, no worktree, and the implementation SHA.
