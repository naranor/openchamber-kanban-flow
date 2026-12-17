# Dispatcher liveness tick Implementation Plan

> **For agentic workers:** Implement on branch `dispatcher-liveness-tick` in this checkout. Do not create a git worktree. Do not spawn subagents. The user forbade `.worktrees/`, push, and pull requests.

**Goal:** A `running` card with no session comes back to `ready` and starts, a past `scheduledAtIso` starts on the waiting-input tick with no other event, and a series of turn failures reaches visible `blocked` on `dispatchFailureLimit` without a person freeing the slot.

**Architecture:** `reclaimOrphanRunning` is domain-only. Every claim pass reclaims no-session `running` cards except in-flight phase-1 ids, then claims. The existing poller timer enqueues that pass and treats `sessions.status` HTTP 404 as session-gone. Start failure, post-nudge `turn-failed`, and orphan reclaim share `dispatchFailureCount`. Unset `dispatchFailureLimit` writes no count and `explainDispatchIdle` adds `limit unset`.

**Tech Stack:** TypeScript strict, Bun test, existing domain/service layout. Timer stays in `src/service/waitingInputPoller.ts`.

## Global Constraints

- `waitingInputPollSeconds` unset means no periodic tick and no new interval.
- Orphan means omitted `assigneeSessionId` or `ServiceHostError.status === 404`. No time threshold.
- `dispatchFailureLimit` unset means no count. The warning text is exactly `limit unset`.
- Do not declare `contributes.schedule`. Do not add `setTimeout` or `setInterval` to `app.ts` or `sessionEvents.ts`.
- Do not change `ORCHESTRATOR_PROTOCOL`.
- Goal session events stay ignored. Goal cards are polled.
- `parentId !== null` and multi-card matches stay ignored.

---

## Task 1: Domain reclaim and warning

- [ ] **Step 1:** Write failing tests in `tests/dispatcherLiveness.test.ts` for `reclaimOrphanRunning` (no session, with session, no open attempt) and for `explainDispatchIdle` order: `dispatcher_off`, then `failure_limit_unset` / `limit unset`, then per-card reasons. A board with `dispatchFailureLimit: 2` and `maxConcurrentRunning: 1` and no ready-card reasons returns `reasons: []`.

- [ ] **Step 2:** Run `bun test tests/dispatcherLiveness.test.ts` and confirm the new cases fail.

- [ ] **Step 3:** Implement `reclaimOrphanRunning` in `src/domain/board.ts` using the same attempt-close helper as `rollbackFailedClaim`, but allow a present `assigneeSessionId`. Export it from `src/domain/index.ts`.

- [ ] **Step 4:** Add the reason in `src/domain/dispatchIdle.ts`. Do not stop claims because of it.

- [ ] **Step 5:** Re-run `bun test tests/dispatcherLiveness.test.ts tests/dispatchReadiness.test.ts`. Update exact reason arrays in `tests/dispatchReadiness.test.ts` so omitted limit includes `limit unset` in the specified order.

## Task 2: Counter and claim-pass reclaim

- [ ] **Step 1:** Add service tests: unset limit, `running` without session, one claim pass ends `running` with a session id. Limit `1` ends `blocked` with `blockReason` `Running card has no session` and `sessions.start` is not called. A card id marked in-flight is still `running` without a session after reclaim.

- [ ] **Step 2:** Run those tests and confirm failure.

- [ ] **Step 3:** In `src/service/dispatcher.ts`, add a helper that increments only when `dispatchFailureLimit` is set and parks with `blockCard` at the limit. Use it from `recordStartFailure`. Add `reclaimOrphans` that skips an in-flight id set, calls `reclaimOrphanRunning`, then the helper with reason `Running card has no session`.

- [ ] **Step 4:** In `src/service/app.ts` `executeDispatcherPass`, call that reclaim under the mutex before `prepareNextClaim`. Add the phase-1 id to the in-flight set before `sessions.start` and remove it in `finally` after attach or start-failure handling.

- [ ] **Step 5:** Re-run the dispatcher liveness tests and `bun test tests/serviceDispatcher.test.ts`.

## Task 3: Poller, startup sweep, schedules

- [ ] **Step 1:** Add tests: poll interval set, ready card `scheduledAtIso` in the past, one poller tick, no `POST /v1/dispatcher/tick`, card starts. Interval unset, no timer and no start. Goal card status `waiting` becomes `blocked` with `awaitingInput: 'unknown'`. Status `ServiceHostError` 404 reclaims; status 0 does not. Service start with a 404 session and unset interval reclaims and starts when the limit is unset.

- [ ] **Step 2:** Run the new tests and confirm failure.

- [ ] **Step 3:** Extend `WaitingInputPollerDeps` with `dispatch(slug)` and `reclaimGone`. Include goal cards in `waitingInputColumn`. On 404 call `reclaimGone`. At the end of `tick`, call `dispatch` once. Wire `dispatch` in `src/service/main.ts` to `schedulePass(slug, 'claim')`.

- [ ] **Step 4:** Add an optional status port on the service. `listen` passes `createHostSessionStatus`. `scheduleStartupClaims` awaits a 404 sweep of every `running` session first. No port means the sweep does not call status.

- [ ] **Step 5:** Re-run `bun test tests/dispatcherLiveness.test.ts tests/waitingInputPoller.test.ts`.

## Task 4: Turn events

- [ ] **Step 1:** Update `tests/serviceSessionEvents.test.ts` so catalog-read and write failures expect `200` `{ ok: true }`. Add a test with `dispatchFailureLimit: 2`, `nudgeMaxAttempts: 1`, two `turn-failed` events, no unblock, final column `blocked` and `blockReason` `Agent turn failed: ProviderError: rate limited`. Add the under-limit case: one failure leaves `ready` and `dispatchFailureCount: 1`.

- [ ] **Step 2:** Run `bun test tests/serviceSessionEvents.test.ts` and confirm the new expectations fail.

- [ ] **Step 3:** In `handleSessionEvent`, log and return `{ ok: true }` on catalog-read and write failure. After nudge exhaustion, call the shared counter for `turn-failed`. Under the limit, move to `ready`, stop the session, enqueue claim. At the limit, block with the existing reason. Triage `turn-failed` uses the counter; triage `turn-finished` does not.

- [ ] **Step 4:** Re-run `bun test tests/serviceSessionEvents.test.ts tests/dispatcherLiveness.test.ts`.

## Task 5: Diagnostics line and full check

- [ ] **Step 1:** Update `tests/plugin.test.ts` so a board that omits the limit expects the `limit unset` line in diagnostics order, after the dispatcher-off line.

- [ ] **Step 2:** Run `bun test` then `bun run check`. Fix product code until both pass. Do not edit linter config and do not add a numeric default.
