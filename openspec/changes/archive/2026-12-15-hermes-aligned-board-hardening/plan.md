# Hermes-aligned board hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix redispatch (B1), remove lease and auto Blocked→Triage, harden service I/O/persistence, add nudges/liveness/settings per owner decisions 1–14, and enrich worker prompts.

**Architecture:** Domain-first TDD for block/session/prompt/heartbeat; service claim and poller changes behind existing enqueue boundaries with host waits outside the mutex; UI for badges/filters/PR hide last. Atomic catalog writer underpins all persists.

**Tech Stack:** TypeScript strict, Bun test, OpenChamber service/plugin/panel IIFE bundles, existing `applyBoardCommand` / dispatcher / waiting-input poller.

## Global Constraints

- No hardcodes or silent fallbacks beyond owner-approved `nudgeMaxAttempts` default `5` on new boards.
- No new debounce timer for search (blur/clear only).
- No journal/prompt truncation caps.
- Do not implement Locked DoD, completion gate, Attention filter, or real PR adapter.
- Comments in English; user-facing answers in Russian only when chatting, not in code.
- `bun run check` must stay green; do not weaken Biome/tsconfig.

## File map

- Domain: `src/domain/board.ts`, `src/domain/events.ts`, settings helpers
- Store: `src/store/boardRepository.ts`
- Service: `src/service/app.ts`, `dispatcher.ts`, `waitingInputPoller.ts`, `sessionEvents.ts`, `main.ts`, catalog write helper
- Plugin: `src/plugin/index.ts`
- UI: `src/ui/surfaceRenderer.ts` / board filters, card tile badges, PR detail, settings drafts
- Prompts: session start builders; triage/goal prompt modules as living paths
- Tests: mirror under `tests/`

---

### Task 1: B1 leave-running clears session (tasks 1.1–1.2)

**Files:**
- Modify: `src/domain/board.ts` (`moveCardInternal`, `requestReview`, `blockCard`, `completeCard`, reject paths)
- Modify: `src/service/*` best-effort stop when clearing
- Test: new/extended dispatcher/block/move tests

**Interfaces:**
- Produces: leave-running omits `assigneeSessionId` except awaiting-input

- [ ] **Step 1:** Write failing test: running card with session → reject to ready → claim starts new session
- [ ] **Step 2:** Run test; confirm fail on sticky session / race stop
- [ ] **Step 3:** Clear session on leave-running paths; keep awaiting-input
- [ ] **Step 4:** Pass tests; commit

### Task 2: Quick resilience B13/B14/B16/B17 + C-P0 (tasks 1.3–1.6)

**Files:** `src/service/app.ts`, `main.ts`, `src/ui/*filters*`, related tests

- [ ] **Step 1:** Failing tests for unblock clearing failure count; emit throw after write; bad JSON 400; search keystrokes no persist
- [ ] **Step 2:** Implement fixes; blur/clear persist for search
- [ ] **Step 3:** Pass tests; commit

### Task 3: Block count + remove triage rule (tasks 2.1–2.2)

**Files:** `src/domain/board.ts` (`planBlockCard`), tile UI, tests under block-unblock

- [ ] **Step 1:** Rewrite same-reason tests to expect blocked + incremented count
- [ ] **Step 2:** Remove `toTriage`; increment count; tile badge
- [ ] **Step 3:** Pass; commit

### Task 4: Remove lease + heartbeat note + hide PR (tasks 2.3–2.5)

**Files:** dispatcher settings, `releaseStale*`, repository parse, plugin heartbeat, PR UI

- [ ] **Step 1:** Delete/fail tests for claim TTL; add legacy parse drop test; heartbeat note tests; PR hide/reject set tests
- [ ] **Step 2:** Implement removals and note wiring; hide PR editor
- [ ] **Step 3:** Pass; commit

### Task 5: Session start + triage/goal prompts + tool copy (tasks 3.1–3.4)

**Files:** prompt builders, triage/goal prompt sources, `src/plugin/index.ts`

- [ ] **Step 1:** Failing prompt snapshot/content tests for protocol, ids, history, triage/goal strings
- [ ] **Step 2:** Implement prompt text; update tool descriptions
- [ ] **Step 3:** Pass; commit

### Task 6: Atomic write + two-phase claim (tasks 4.1–4.2)

**Files:** catalog writer, `dispatcher.ts`, `app.ts`

- [ ] **Step 1:** Failing tests for rename writer and claim-before-start rollback
- [ ] **Step 2:** Implement atomic write; two-phase claim/attach
- [ ] **Step 3:** Pass; commit

### Task 7: Settings + liveness + nudges + host I/O (tasks 4.3–4.7)

**Files:** settings domain/UI, `waitingInputPoller.ts`, `sessionEvents.ts`, enqueue boundaries

- [ ] **Step 1:** Tests for new settings round-trip; idle badge vs force review; stop/recovery nudge budget; host timeout; start-up claim wake; heartbeat no wake
- [ ] **Step 2:** Implement settings, poller idle streak, nudges, host side-lane + timeout
- [ ] **Step 3:** Pass; commit

### Task 8: Full check and bundle (tasks 5.1–5.2)

- [ ] **Step 1:** Fix any remaining broken tests referencing triage/lease/stale
- [ ] **Step 2:** Run `bun run check`; rebuild artifacts
- [ ] **Step 3:** Commit green tree

---

## Execution notes

- Prefer one commit per Task group above during apply.
- Exact idle-forced review summary string: lock in Task 7 tests first (`Session idle` or similar — choose one English string and use everywhere).
- Exact PR-unavailable error string: lock in Task 4 tests first.
- Do not reintroduce `claimTtlMs` or same-block→triage under alternate names.
