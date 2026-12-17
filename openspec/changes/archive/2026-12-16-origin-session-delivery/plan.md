# Origin Session Delivery Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Record the creating session on agent cards and send one restart-safe turn to that session when the root is done and when a card in the tree is blocked.

**Architecture:** Domain stamps `originSessionId` and `originSubscriptions` when create or link runs with a caller or an existing parent origin. `planOriginCatalog` reads the event log, claims seqs on the board, and returns prompt strings. The service persists that board, then calls `sessionControl.send`.

**Tech Stack:** TypeScript strict, Bun test, existing `host.sessions.send` via `ServiceSessionControl`.

## Global Constraints

- No new numeric limit, timeout, or retry. Prompt cap is the existing `GUEST_ATTACH_TEXT_MAX` (16000).
- No silent origin when `callerSessionId` is absent, except inheritance from a parent that already has one.
- Mixed origins throw `Origin sessions differ` and do not write.
- Claim seqs before send. A failed send does not clear the claim.
- No worktree. No push. Do not stage `dev/` or new dotpaths outside this change.

---

### Task 1: Persist and stamp origin

**Files:**
- Modify: `src/domain/board.ts`
- Modify: `src/domain/agentGraph.ts` (`CreateCardGraphInput.originSessionId`)
- Modify: `src/domain/events.ts`
- Create: `src/domain/originSession.ts`
- Modify: `src/store/boardRepository.ts`
- Test: `tests/originSession.test.ts`

**Interfaces:**
- Produces: `assignOriginToNewCards(board, newCardIds, callerOrigin)` and `inheritOriginOnLink(board, childId)`
- Produces: `BoardState.originSubscriptions`, `BoardState.originDeliveredSeqs`, `TaskCard.originSessionId`

- [ ] **Step 1:** Failing round-trip and create/graph/link tests
- [ ] **Step 2:** Implement stamp, inherit, serialize, deserialize
- [ ] **Step 3:** `bun test tests/originSession.test.ts`

### Task 2: Plan turns and send them

**Files:**
- Create: `src/service/originDelivery.ts`
- Modify: `src/service/app.ts` (`wireCommand`, `writeDocument`, `openCatalog`)
- Test: `tests/originDelivery.test.ts`

**Interfaces:**
- Consumes: `originSubscriptions`, event `seq`, `attachmentAbsolutePath`
- Produces: `planOriginCatalog(catalog, dataDir) -> { catalog, turns }`
- Turns: `{ sessionId, prompt }`

- [ ] **Step 1:** Failing planner tests for done, blocked, exhausted park, escape, over-long, and a second plan that sends nothing
- [ ] **Step 2:** Implement the planner
- [ ] **Step 3:** Service copies `callerSessionId` into create commands, persists claims, then `sessions.send`
- [ ] **Step 4:** `bun test tests/originDelivery.test.ts` then `bun test` and `bun run check`

### Task 3: Receipt

- [ ] **Step 1:** Mark `tasks.md` complete and write `apply.md` noting branch `origin-session-delivery` and no worktree
